import {readFileSync} from 'node:fs'
import {describe, expect, it} from 'vitest'
import type {PluginLlmMessage} from '@fdunav/sdk'
import {chunkSegments} from '../src/notes/chunk'
import {ENRICH_NOTE_LIMIT, generateNotes} from '../src/notes/generate'
import {bigramDice, cleanTranscript, clock, combineMaterial, fingerprint, pptMaterial, transcriptMaterial} from '../src/notes/material'
import {cleanOcrText} from '../src/notes/ocr-text'
import {detectNoteLanguage, EN_SECTIONS, enrichMessages, mapMessages, mergeMessages, noteSections, reduceMessages, transcriptRepairMessages} from '../src/notes/prompts'
import {readableLength} from '../src/notes/quick'
import {TRANSCRIPT_MIN_RELEVANCE, transcriptRelevance} from '../src/notes/relevance'
import {judgeTranscriptAbnormal, repairTranscript, repairTranscriptIfAbnormal, splitTranscriptChunks, transcriptSample} from '../src/notes/transcript'
import {noteKey} from '../src/store'

describe('material', () => {
    const slides = [
        {order: 1, seconds: 0, at: '00:00', imageUrl: 'https://icourse.fudan.edu.cn/ppt/a/1.jpg', text: '极限的定义'},
        {order: 2, seconds: 65, at: '01:05', imageUrl: 'https://icourse.fudan.edu.cn/ppt/a/2.jpg'}
    ]
    const transcript = [
        {start: 5, end: 10, text: '第一段'},
        {start: 70, end: 80, text: '第二段'}
    ]

    it('builds a PPT-only material from slide text', () => {
        const material = pptMaterial(slides)
        expect(material?.source).toBe('ppt')
        expect(material?.segments).toEqual([{at: '00:00', text: '【课件第 1 页】极限的定义'}])
        expect(material?.slideCount).toBe(1)
        expect(material?.speechCount).toBe(0)
    })

    it('builds a transcript-only material when there is no slide text', () => {
        const material = transcriptMaterial(transcript)
        expect(material?.source).toBe('transcript')
        expect(material?.segments).toEqual([
            {at: '00:05', text: '第一段'},
            {at: '01:10', text: '第二段'}
        ])
        expect(material?.speechCount).toBe(2)
    })

    it('combines OCR slide text and transcript in time order', () => {
        const ocr = {'https://icourse.fudan.edu.cn/ppt/a/1.jpg': '极限的定义', 'https://icourse.fudan.edu.cn/ppt/a/2.jpg': '例题：求极限'}
        const material = combineMaterial(slides, ocr, transcript)
        expect(material?.source).toBe('mixed')
        expect(material?.segments).toEqual([
            {at: '00:00', text: '【课件第 1 页】极限的定义'},
            {at: '00:05', text: '第一段'},
            {at: '01:05', text: '【课件第 2 页】例题：求极限'},
            {at: '01:10', text: '第二段'}
        ])
        expect(material?.slideCount).toBe(2)
        expect(material?.speechCount).toBe(2)
    })

    it('falls back to the transcript when OCR produced nothing', () => {
        const material = combineMaterial(slides.map(slide => ({...slide, text: undefined})), {}, transcript)
        expect(material?.source).toBe('transcript')
        expect(material?.slideCount).toBe(0)
    })

    it('returns null when there is no usable material', () => {
        expect(combineMaterial([], {}, [])).toBeNull()
        expect(pptMaterial([])).toBeNull()
        expect(transcriptMaterial([])).toBeNull()
    })

    it('formats clocks and fingerprints stably', () => {
        expect(clock(0)).toBe('00:00')
        expect(clock(65)).toBe('01:05')
        expect(clock(3725)).toBe('1:02:05')
        expect(fingerprint([{text: 'a'}])).toBe(fingerprint([{text: 'a'}]))
        expect(fingerprint([{text: 'a'}])).not.toBe(fingerprint([{text: 'b'}]))
    })
})

describe('transcriptRelevance', () => {
    const mathVisual = ['反常积分与瑕点', '瑕积分的收敛判别法', '一致收敛的判别法', '例题 计算反常积分', '定理 比较判别法 极限判别法']
    const mathTranscript = [
        {text: '今天我们讲反常积分，先看瑕点的定义'},
        {text: '对于瑕积分，判断其收敛性需要比较判别法'},
        {text: '一致收敛的判别方法包括魏尔斯特拉斯判别法'}
    ]
    const languageTranscript = [
        {text: '除非才这个句式表示必要条件，成数表示凑合'},
        {text: '观念和观点不同，笼子里有梦想的口号'},
        {text: '限制语言表达，凑合着完成词汇练习'}
    ]

    it('scores a matching math transcript high', () => {
        expect(transcriptRelevance(mathTranscript, mathVisual)).toBeGreaterThanOrEqual(TRANSCRIPT_MIN_RELEVANCE)
    })

    it('scores an unrelated language transcript below the threshold', () => {
        expect(transcriptRelevance(languageTranscript, mathVisual)).toBeLessThan(TRANSCRIPT_MIN_RELEVANCE)
    })

    it('returns zero when the transcript or visual texts are empty', () => {
        expect(transcriptRelevance([], mathVisual)).toBe(0)
        expect(transcriptRelevance(mathTranscript, [])).toBe(0)
        expect(transcriptRelevance([], [])).toBe(0)
    })

    it('ignores stop words', () => {
        expect(transcriptRelevance([{text: '我们'}, {text: '这个'}], ['我们 这个'])).toBe(0)
        expect(transcriptRelevance([{text: '我们'}, {text: '这个'}, {text: '反常积分'}], ['反常积分'])).toBeCloseTo(1 / 3)
    })
})

describe('transcript repair', () => {
    const li = {family: '理' as const, college: '数学科学学院', politics: false, basis: '', confident: true}
    const mathVisual = ['反常积分与瑕点', '瑕积分的收敛判别法', '一致收敛的判别法', '例题 计算反常积分', '定理 比较判别法 极限判别法']
    const accentTranscript = [
        {start: 0, end: 5, text: '除非才这个句式表示必要条件，成数表示凑合'},
        {start: 5, end: 10, text: '观念和观点不同，笼子里有梦想的口号'},
        {start: 10, end: 15, text: '限制语言表达，凑合着完成词汇练习'}
    ]

    const LABEL = '有口音需推测'

    it('judges transcript abnormalities with the LLM instead of visual relevance', async () => {
        const calls: PluginLlmMessage[][] = []
        const requestIds: string[] = []
        const fake = (reply: string) => ({
            async complete(input: {requestId: string; messages: PluginLlmMessage[]}) {
                requestIds.push(input.requestId)
                calls.push(input.messages)
                return reply
            }
        })
        await expect(judgeTranscriptAbnormal(fake('是'), accentTranscript, '微积分AⅠ 第3讲', li)).resolves.toBe(true)
        expect(calls).toHaveLength(1)
        expect(requestIds[0]).toMatch(/^icr-judge-/)
        const prompt = calls[0].map(item => item.content).join('\n')
        expect(prompt).toContain('只回答「是」或「否」')
        expect(prompt).toContain('口音')
        expect(prompt).toContain('转写质量差')
        expect(prompt).toContain('语无伦次')
        expect(prompt).toContain('微积分AⅠ 第3讲')
        expect(prompt).toContain('理类（数学科学学院）')
        expect(prompt).toContain(accentTranscript[0].text)
        await expect(judgeTranscriptAbnormal(fake('否'), accentTranscript, '讲次')).resolves.toBe(false)
        await expect(judgeTranscriptAbnormal(fake('不是'), accentTranscript, '讲次')).resolves.toBe(false)
        await expect(judgeTranscriptAbnormal(fake(''), accentTranscript, '讲次')).resolves.toBe(false)
        const failing = {async complete(): Promise<string> { throw new Error('judge down') }}
        await expect(judgeTranscriptAbnormal(failing, accentTranscript, '讲次')).resolves.toBe(false)
        const silent = {async complete(): Promise<string> { throw new Error('should not be called') }}
        await expect(judgeTranscriptAbnormal(silent, [], '讲次')).resolves.toBe(false)
    })

    it('truncates the transcript sample sent to the judge to 6000 characters', async () => {
        const calls: PluginLlmMessage[][] = []
        const llm = {
            async complete(input: {requestId: string; messages: PluginLlmMessage[]}) {
                calls.push(input.messages)
                return '否'
            }
        }
        const long = [{start: 0, end: 1, text: '甲'.repeat(6000) + '乙'.repeat(500)}]
        await judgeTranscriptAbnormal(llm, long, '讲次')
        const user = calls[0][1].content as string
        expect(user).toContain('甲'.repeat(6000))
        expect(user).not.toContain('乙乙乙')
        expect(transcriptSample(long)).toHaveLength(6000)
    })

    it('packs segments into chunks without splitting and keeps first/last timestamps', () => {
        const chunks = splitTranscriptChunks(accentTranscript.map(segment => ({...segment, text: '字'.repeat(1500)})))
        expect(chunks.map(chunk => chunk.map(segment => segment.start))).toEqual([[0, 5], [10]])
        expect(chunks[0][0].start).toBe(0)
        expect(chunks[0][chunks[0].length - 1].end).toBe(10)
        expect(chunks[1][0].start).toBe(10)
        expect(chunks[1][0].end).toBe(15)
        const pieces = splitTranscriptChunks([{start: 5, end: 9, text: 'x'.repeat(25)}], 10)
        expect(pieces.map(chunk => chunk[0].text)).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)])
        expect(pieces.map(chunk => [chunk[0].start, chunk[0].end])).toEqual([[5, 9], [5, 9], [5, 9]])
    })

    it('repairs each chunk with aligned timestamps and no accent label', async () => {
        const calls: PluginLlmMessage[][] = []
        const requestIds: string[] = []
        const llm = {
            async complete(input: {requestId: string; messages: PluginLlmMessage[]}) {
                requestIds.push(input.requestId)
                calls.push(input.messages)
                return calls.length === 1 ? '反常积分的定义与瑕点' : '一致收敛的判别法'
            }
        }
        const segments = [
            {start: 0, end: 10, text: '甲'.repeat(1500)},
            {start: 10, end: 20, text: '乙'.repeat(1500)},
            {start: 20, end: 30, text: '丙'.repeat(1500)}
        ]
        const result = await repairTranscript(llm, segments, mathVisual, '微积分AⅠ 第3讲', li)
        expect(result).toEqual([
            {start: 0, end: 20, text: '反常积分的定义与瑕点'},
            {start: 20, end: 30, text: '一致收敛的判别法'}
        ])
        expect(result!.map(segment => segment.text).join('\n')).not.toContain(LABEL)
        expect(calls).toHaveLength(2)
        expect(requestIds[0]).toMatch(/^icr-repair-/)
        expect(requestIds[0]).not.toBe(requestIds[1])
        const system = calls[0][0].content
        const user = calls[0][1].content
        expect(system).toContain('口音')
        expect(system).toContain('推断')
        expect(system).toContain('校正')
        expect(system).toContain('LaTeX')
        expect(user).toContain('微积分AⅠ 第3讲')
        expect(user).toContain('理类（数学科学学院）')
        expect(user).toContain('反常积分与瑕点')
        expect(user).toContain('甲'.repeat(100))
    })

    it('truncates the visual sample and keeps the original text of a failed chunk', async () => {
        const calls: PluginLlmMessage[][] = []
        const llm = {
            async complete(input: {requestId: string; messages: PluginLlmMessage[]}) {
                calls.push(input.messages)
                if (calls.length === 1) throw new Error('llm failed')
                return calls.length === 2 ? '   ' : '校正后的内容'
            }
        }
        const segments = [
            {start: 0, end: 10, text: '错识一'.repeat(900)},
            {start: 10, end: 20, text: '错识二'.repeat(900)},
            {start: 20, end: 30, text: '错识三'.repeat(900)}
        ]
        const visual = ['画面文字'.repeat(1500), '乙'.repeat(10)]
        const result = await repairTranscript(llm, segments, visual, '讲次', li)
        expect(calls).toHaveLength(3)
        expect(result).not.toBeNull()
        expect(result![0].text).toBe(segments[0].text)
        expect(result![1].text).toBe(segments[1].text)
        expect(result![2].text).toBe('校正后的内容')
        expect(result!.map(segment => segment.text).join('\n')).not.toContain(LABEL)
        expect(result![0].start).toBe(0)
        expect(result![0].end).toBe(10)
        expect(result![2].start).toBe(20)
        expect(result![2].end).toBe(30)
        const userContent = calls[0][1].content as string
        const visualPart = userContent.split('可靠的课堂画面文字（视频帧/课件 OCR 节选）：\n')[1]?.split('\n原始 ASR 文字稿')[0] ?? ''
        expect(visualPart.length).toBe(6000)
        expect(userContent).not.toContain('乙乙乙乙乙')
    })

    it('returns null when every chunk fails or returns empty', async () => {
        const throwing = {async complete(): Promise<string> { throw new Error('down') }}
        await expect(repairTranscript(throwing, accentTranscript, mathVisual, '讲次')).resolves.toBeNull()
        const empty = {async complete(): Promise<string> { return '   ' }}
        await expect(repairTranscript(empty, accentTranscript, mathVisual, '讲次')).resolves.toBeNull()
        const none = {async complete(): Promise<string> { return '不应被调用' }}
        await expect(repairTranscript(none, [], mathVisual, '讲次')).resolves.toBeNull()
    })

    it('rethrows AbortError instead of swallowing it', async () => {
        const pre = new AbortController()
        pre.abort()
        let calls = 0
        const llm = {async complete(): Promise<string> { calls++; return '校正' }}
        await expect(repairTranscript(llm, accentTranscript, mathVisual, '讲次', undefined, pre.signal)).rejects.toMatchObject({name: 'AbortError'})
        expect(calls).toBe(0)

        const live = new AbortController()
        const aborting = {
            async complete(): Promise<string> {
                calls++
                live.abort()
                throw new Error('aborted')
            }
        }
        await expect(repairTranscript(aborting, accentTranscript, mathVisual, '讲次', undefined, live.signal)).rejects.toMatchObject({name: 'AbortError'})
        expect(calls).toBe(1)

        const judgePre = new AbortController()
        judgePre.abort()
        await expect(judgeTranscriptAbnormal(llm, accentTranscript, '讲次', undefined, judgePre.signal)).rejects.toMatchObject({name: 'AbortError'})
        expect(calls).toBe(1)

        const gateLive = new AbortController()
        const gateAborting = {
            async complete(): Promise<string> {
                calls++
                gateLive.abort()
                throw new Error('aborted')
            }
        }
        await expect(repairTranscriptIfAbnormal(gateAborting, accentTranscript, mathVisual, '讲次', undefined, gateLive.signal)).rejects.toMatchObject({name: 'AbortError'})
        expect(calls).toBe(2)
    })

    it('builds repair prompts with accent, inference, OCR text, raw transcript and LaTeX', () => {
        const zh = transcriptRepairMessages('微积分AⅠ 第3讲：反常积分', '除非才这个句式表示必要条件', '反常积分与瑕点\n瑕积分的收敛判别法', li).map(item => item.content).join('\n')
        expect(zh).toContain('口音')
        expect(zh).toContain('推断')
        expect(zh).toContain('校正')
        expect(zh).toContain('画面文字')
        expect(zh).toContain('OCR')
        expect(zh).toContain('微积分AⅠ 第3讲：反常积分')
        expect(zh).toContain('理类（数学科学学院）')
        expect(zh).toContain('反常积分与瑕点')
        expect(zh).toContain('除非才这个句式表示必要条件')
        expect(zh).toContain('LaTeX')
        const en = transcriptRepairMessages('Calculus Lecture 3', 'unless ... only if ...', 'Improper integrals and singular points', li, 'en').map(item => item.content).join('\n')
        expect(en).toContain('accent')
        expect(en).toContain('infer')
        expect(en).toContain('corrected transcript')
        expect(en).toContain('Improper integrals and singular points')
        expect(en).toContain('unless ... only if ...')
        expect(en).toContain('LaTeX')
        expect(zh).not.toContain(LABEL)
        expect(en).not.toContain(LABEL)
    })

    it('keeps repair prompts within host message limits', () => {
        for (const messages of [transcriptRepairMessages('讲次', 'x'.repeat(4000), 'y'.repeat(6000)), transcriptRepairMessages('Lecture', 'x'.repeat(4000), 'y'.repeat(6000), undefined, 'en')]) {
            expect(messages.length).toBeLessThanOrEqual(20)
            expect(messages.reduce((sum: number, item: PluginLlmMessage) => sum + item.content.length, 0)).toBeLessThanOrEqual(48000)
            for (const item of messages) expect(item.content.length).toBeLessThanOrEqual(24000)
        }
    })

    it('repairs only when the judge answers 是 and outputs no accent label', async () => {
        const calls: PluginLlmMessage[][] = []
        const llm = {
            async complete(input: {requestId: string; messages: PluginLlmMessage[]}) {
                calls.push(input.messages)
                return calls.length === 1 ? '是' : '反常积分的定义与瑕点'
            }
        }
        const result = await repairTranscriptIfAbnormal(llm, accentTranscript, [], '微积分AⅠ 第3讲', li)
        expect(result).toEqual({segments: [{start: 0, end: 15, text: '反常积分的定义与瑕点'}], repaired: true, failed: false})
        expect(result.segments.map(segment => segment.text).join('\n')).not.toContain(LABEL)
        expect(calls).toHaveLength(2)
        const repairUser = calls[1][1].content as string
        expect(repairUser).toContain('（无）')
        expect(calls.map(messages => messages.map(item => item.content).join('\n')).join('\n')).not.toContain(LABEL)
    })

    it('keeps the original transcript when the judge answers 否 or fails', async () => {
        const calls: PluginLlmMessage[][] = []
        const answering = {
            async complete(input: {requestId: string; messages: PluginLlmMessage[]}) {
                calls.push(input.messages)
                return '否'
            }
        }
        const kept = await repairTranscriptIfAbnormal(answering, accentTranscript, mathVisual, '讲次', li)
        expect(kept).toEqual({segments: accentTranscript, repaired: false, failed: false})
        expect(kept.segments.map(segment => segment.text).join('\n')).not.toContain(LABEL)
        expect(calls).toHaveLength(1)
        let failingCalls = 0
        const failing = {
            async complete(): Promise<string> {
                failingCalls++
                throw new Error('judge down')
            }
        }
        const fallback = await repairTranscriptIfAbnormal(failing, accentTranscript, mathVisual, '讲次', li)
        expect(fallback).toEqual({segments: accentTranscript, repaired: false, failed: false})
        expect(failingCalls).toBe(1)
    })

    it('keeps the original text unchanged when the judge answers 是 but every repair chunk fails', async () => {
        let calls = 0
        const llm = {
            async complete(): Promise<string> {
                calls++
                if (calls === 1) return '是'
                throw new Error('repair down')
            }
        }
        const result = await repairTranscriptIfAbnormal(llm, accentTranscript, mathVisual, '讲次', li)
        expect(result).toEqual({segments: accentTranscript, repaired: false, failed: true})
        expect(result.segments.map(segment => segment.text).join('\n')).not.toContain(LABEL)
        expect(calls).toBe(2)
    })

    it('does not mention the removed accent label in map prompts or completion copy', () => {
        const zh = mapMessages(1, 2, '素材', '讲次').map(item => item.content).join('\n')
        expect(zh).not.toContain(LABEL)
        const en = mapMessages(1, 2, 'material', 'Lecture', 'en').map(item => item.content).join('\n')
        expect(en).not.toContain(LABEL)
        expect(zh).toContain('课件第 N 页')
        const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
        expect(app).not.toContain(LABEL)
        expect(app).toContain('文字稿疑有口音或转写质量差，已按课堂内容推断校正')
        expect(app).toContain('文字稿疑有口音或转写质量差，推断失败，已保留原文')
    })
})

describe('cleanOcrText', () => {
    it('trims lines, collapses spaces and drops empty lines', () => {
        expect(cleanOcrText('  定 义   域\n\n  值域  \r\n ')).toBe('定 义 域\n值域')
        expect(cleanOcrText('x'.repeat(5000))).toHaveLength(4000)
    })
})

describe('chunkSegments', () => {
    it('splits at segment boundaries without timestamps', () => {
        const chunks = chunkSegments([{at: '00:01', text: 'abcd'}, {at: '00:30', text: 'xy'}], 5)
        expect(chunks).toEqual(['abcd', 'xy'])
    })

    it('hard-splits an oversized segment', () => {
        const chunks = chunkSegments([{text: 'x'.repeat(25)}], 10)
        expect(chunks).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)])
    })
})

describe('prompts', () => {
    it('builds valid message lists within host limits', () => {
        for (const messages of [mapMessages(1, 2, 'x'.repeat(12000), '讲次'), mergeMessages('讲次', 'x'.repeat(20000)), reduceMessages('讲次', 'x'.repeat(20000)), enrichMessages('讲次', 'x'.repeat(20000)), enrichMessages('Lecture', 'x'.repeat(20000), 'en')]) {
            expect(messages.length).toBeLessThanOrEqual(20)
            expect(messages.reduce((sum: number, item: PluginLlmMessage) => sum + item.content.length, 0)).toBeLessThanOrEqual(48000)
            for (const item of messages) expect(item.content.length).toBeLessThanOrEqual(24000)
        }
    })

    it('asks for slide-aware student notes with formulas and sources', () => {
        const map = mapMessages(1, 2, '素材', '讲次').map(item => item.content).join('\n')
        expect(map).toContain('课件第 N 页')
        expect(map).toContain('LaTeX')
        const li = {family: '理' as const, college: '数学科学学院', politics: false, basis: '', confident: true}
        const reduce = reduceMessages('讲次', '提纲', 'zh', li).map(item => item.content).join('\n')
        expect(reduce).toContain('术语与定义')
        expect(reduce).toContain('定理·规律与证明（含推导）')
        expect(reduce).toContain('例题与解题步骤')
        expect(reduce).toContain('易错点与考点')
        expect(reduce).not.toContain('定理与公式')
        expect(reduce).not.toContain('mm:ss')
        const liMap = mapMessages(1, 2, '素材', '讲次', 'zh', li).map(item => item.content).join('\n')
        expect(liMap).toContain('术语与定义')
        expect(liMap).toContain('视觉素材为主干')
        expect(liMap).not.toContain('mm:ss')
    })

    it('asks for gap completion and proofs without altering the material reproduction', () => {
        const li = {family: '理' as const, college: '数学科学学院', politics: false, basis: '', confident: true}
        const zh = enrichMessages('讲次', '## 本节速览\n（未完成）', 'zh', li).map(item => item.content).join('\n')
        expect(zh).toContain('疑似')
        expect(zh).toContain('未完成')
        expect(zh).toContain('补充证明')
        expect(zh).toContain('（补充）')
        expect(zh).toContain('（证明补充）')
        expect(zh).toContain('来源标注')
        expect(zh).toContain('LaTeX')
        expect(zh).toContain('小节结构')
        expect(zh).toContain('大学课程层次')
        expect(zh).toContain('理类（数学科学学院）')
        expect(zh).toContain('## 本节速览\n（未完成）')
        const en = enrichMessages('Lecture', '## Overview\n(incomplete)', 'en').map(item => item.content).join('\n')
        expect(en).toContain('(supplement)')
        expect(en).toContain('(proof supplement)')
        expect(en).toContain('source labels')
        expect(en).toContain('LaTeX')
        expect(en).toContain('mainly in English')
        expect(en).toContain('## Overview\n(incomplete)')
    })
})

function fakeLlm(outlineLength: number) {
    const calls: PluginLlmMessage[][] = []
    const cancelled: string[] = []
    return {
        calls,
        cancelled,
        llm: {
            async stream(input: {requestId: string; messages: PluginLlmMessage[]}, onDelta: (text: string) => void) {
                calls.push(input.messages)
                onDelta('片段')
                return '新'.repeat(outlineLength)
            },
            async cancel(id: string) {
                cancelled.push(id)
                return true
            }
        }
    }
}

describe('generateNotes', () => {
    it('maps each chunk then reduces to the final note and reports outlines', async () => {
        const fake = fakeLlm(50)
        const progress: string[] = []
        const outlines: string[] = []
        const result = await generateNotes('讲次', [{text: '素材'}], fake.llm, {
            onProgress: info => progress.push(info.phase),
            onOutline: (index, outline) => outlines.push(index + ':' + outline.length)
        })
        expect(fake.calls).toHaveLength(3)
        expect(fake.calls[0][1].content).toContain('第 1/1 段')
        expect(fake.calls[1][1].content).toContain('## 本节速览')
        expect(fake.calls[2][1].content).toContain('补全')
        expect(result).toHaveLength(50)
        expect(progress).toEqual(['map', 'final', 'enrich'])
        expect(outlines).toEqual(['1:50'])
    })

    it('replaces the note with the enrich output and reports the enrich phase', async () => {
        const calls: PluginLlmMessage[][] = []
        const replies = ['提纲', '原笔记', '原笔记\n（补充）完成推导']
        const progress: string[] = []
        const llm = {
            async stream(input: {messages: PluginLlmMessage[]}, onDelta: (text: string) => void) {
                calls.push(input.messages)
                const reply = replies[calls.length - 1]
                onDelta(reply)
                return reply
            },
            async cancel() { return true }
        }
        const result = await generateNotes('讲次', [{text: '素材'}], llm, {onProgress: info => progress.push(info.phase)})
        expect(calls).toHaveLength(3)
        expect(calls[2][1].content).toContain('原笔记')
        expect(result).toBe('原笔记\n（补充）完成推导')
        expect(progress).toEqual(['map', 'final', 'enrich'])
    })

    it('skips enrich in quick mode', async () => {
        const fake = fakeLlm(50)
        const progress: string[] = []
        const result = await generateNotes('讲次', [{text: '素材'}], fake.llm, {onProgress: info => progress.push(info.phase)}, undefined, true)
        expect(fake.calls).toHaveLength(2)
        expect(progress).toEqual(['map', 'final'])
        expect(progress).not.toContain('enrich')
        expect(result).toHaveLength(50)
    })

    it('skips enrich when the note exceeds the enrich limit', async () => {
        const fake = fakeLlm(ENRICH_NOTE_LIMIT + 1)
        const progress: string[] = []
        const result = await generateNotes('讲次', [{text: '素材'}], fake.llm, {onProgress: info => progress.push(info.phase)})
        expect(fake.calls).toHaveLength(2)
        expect(progress).toEqual(['map', 'final'])
        expect(result).toHaveLength(ENRICH_NOTE_LIMIT + 1)
    })

    it('falls back to the original note when enrich fails', async () => {
        let calls = 0
        const progress: string[] = []
        const llm = {
            async stream(_input: {messages: PluginLlmMessage[]}, onDelta: (text: string) => void) {
                calls++
                if (calls === 3) throw new Error('enrich failed')
                const reply = calls === 1 ? '提纲' : '原笔记'
                onDelta(reply)
                return reply
            },
            async cancel() { return true }
        }
        const result = await generateNotes('讲次', [{text: '素材'}], llm, {onProgress: info => progress.push(info.phase)})
        expect(calls).toBe(3)
        expect(result).toBe('原笔记')
        expect(progress).toEqual(['map', 'final', 'enrich'])
    })

    it('rethrows when aborted during enrich', async () => {
        const controller = new AbortController()
        let calls = 0
        const llm = {
            async stream(_input: {messages: PluginLlmMessage[]}, onDelta: (text: string) => void) {
                calls++
                if (calls === 3) {
                    controller.abort()
                    const error = new Error('aborted')
                    error.name = 'AbortError'
                    throw error
                }
                onDelta('片段')
                return '新'.repeat(50)
            },
            async cancel() { return true }
        }
        await expect(generateNotes('讲次', [{text: '素材'}], llm, {signal: controller.signal})).rejects.toThrow('aborted')
        expect(calls).toBe(3)
    })

    it('adds merge rounds when outlines exceed the reduce budget', async () => {
        const fake = fakeLlm(8000)
        const segments = [{text: 'a'.repeat(12000)}, {text: 'b'.repeat(12000)}, {text: 'c'.repeat(12000)}]
        const progress: string[] = []
        await generateNotes('讲次', segments, fake.llm, {onProgress: info => progress.push(info.phase)})
        expect(progress.filter(phase => phase === 'map')).toHaveLength(3)
        expect(progress.filter(phase => phase === 'merge').length).toBeGreaterThan(0)
        expect(progress[progress.length - 1]).toBe('enrich')
        for (const messages of fake.calls) {
            expect(messages.reduce((sum, item) => sum + item.content.length, 0)).toBeLessThanOrEqual(48000)
        }
    })

    it('rejects when there is no material', async () => {
        const fake = fakeLlm(10)
        await expect(generateNotes('讲次', [], fake.llm)).rejects.toThrow('没有可用于生成笔记的素材')
    })

    it('stops when the signal is aborted', async () => {
        const fake = fakeLlm(10)
        const controller = new AbortController()
        controller.abort()
        await expect(generateNotes('讲次', [{text: '素材'}], fake.llm, {signal: controller.signal})).rejects.toThrow()
        expect(fake.calls).toHaveLength(0)
    })
})

describe('store keys', () => {
    it('namespaces notes by course and lecture', () => {
        expect(noteKey('123', '456')).toBe('note:123:456')
    })
})

describe('cleanTranscript', () => {
    it('drops filler segments and consecutive duplicates', () => {
        const segments = [
            {start: 0, end: 2, text: '嗯'},
            {start: 2, end: 4, text: '啊。'},
            {start: 4, end: 8, text: '今天我们讲极限的定义'},
            {start: 8, end: 12, text: '今天我们讲极限的定义。'},
            {start: 12, end: 14, text: '好的'},
            {start: 14, end: 18, text: '下面看例题'}
        ]
        const cleaned = cleanTranscript(segments)
        expect(cleaned.segments.map(s => s.text)).toEqual(['今天我们讲极限的定义', '下面看例题'])
        expect(cleaned.removed).toBe(4)
    })
})

describe('combineMaterial dedupe', () => {
    it('keeps only the first slide with the same text', () => {
        const slides = [
            {order: 1, seconds: 0, at: '00:00', imageUrl: 'u1'},
            {order: 2, seconds: 60, at: '01:00', imageUrl: 'u2'},
            {order: 3, seconds: 120, at: '02:00', imageUrl: 'u3'}
        ]
        const ocr = {u1: '极限的定义', u2: '极限的定义', u3: '极限的运算法则'}
        const material = combineMaterial(slides, ocr, [])
        expect(material?.slideCount).toBe(2)
        expect(material?.segments.map(s => s.text)).toEqual(['【课件第 1 页】极限的定义', '【课件第 3 页】极限的运算法则'])
    })
})
describe('detectNoteLanguage', () => {
    it('detects English and Chinese lecture material', () => {
        expect(detectNoteLanguage([{text: 'The Healing Power of Nature: cities keep the body on guard and the mind switched on.'}])).toBe('en')
        expect(detectNoteLanguage([{text: '今天我们讲极限的定义与运算法则'}])).toBe('zh')
        expect(detectNoteLanguage([{text: '【课件第 1 页】The healing power of nature'}])).toBe('en')
        expect(detectNoteLanguage([])).toBe('zh')
    })

    it('ignores LaTeX math so blackboard math lectures stay Chinese', () => {
        const math = '左上黑板： \\[ \\begin{aligned} &|y_n(x)-y_0(x)| = |\\int_{x_0}^{x} f(t,y_n(t))dt| \\end{aligned} \\] 由压缩映射原理可得'
        expect(detectNoteLanguage([{text: math}])).toBe('zh')
    })
})

describe('English lecture prompts', () => {
    it('asks for English-first notes with new words, concepts and skills', () => {
        const map = mapMessages(1, 2, 'material', 'B4U6 Nature and Man', 'en').map(item => item.content).join('\n')
        expect(map).toContain('Mainly in English')
        expect(map).toContain('new words & phrases')
        expect(map).toContain('techniques')
        const reduce = reduceMessages('B4U6', 'outline', 'en').map(item => item.content).join('\n')
        expect(reduce).toContain('## New Words & Phrases')
        expect(reduce).toContain('## Skills & Techniques')
        expect(reduce).toContain('mainly in English')
        expect(reduce).toContain('LOW-PRIORITY')
    })

    it('keeps the Chinese prompt for Chinese lectures', () => {
        const reduce = reduceMessages('讲次', '提纲').map(item => item.content).join('\n')
        expect(reduce).toContain('本节速览')
        expect(reduce).not.toContain('New Words')
    })

    it('generateNotes picks the English prompt track automatically', async () => {
        const calls: PluginLlmMessage[][] = []
        const llm = {
            async stream(input: {messages: PluginLlmMessage[]}, _onDelta: (text: string) => void) { calls.push(input.messages); return 'note' },
            async cancel() { return true }
        }
        await generateNotes('B4U6', [{text: 'The Healing Power of Nature: cities keep the body on guard and the mind switched on and more English text here.'}], llm)
        expect(calls[0][0].content).toContain('English-language course')
    })
})
describe('note sections', () => {
    const families = ['文', '理', '工', '医', '通识', '通用'] as const
    const cls = (family: typeof families[number]) => ({family, college: '', politics: false, basis: '', confident: true})

    it('defaults to every template section except 时间轴要点 for Chinese', () => {
        for (const family of families) {
            const template = noteSections(family)
            expect(template).toContain('时间轴要点')
            template.push('额外')
            expect(noteSections(family)).not.toContain('额外')
            const reduce = reduceMessages('讲次', '提纲', 'zh', cls(family)).map(item => item.content).join('\n')
            expect(reduce).not.toContain('时间轴要点')
            for (const section of noteSections(family).filter(item => item !== '时间轴要点')) {
                expect(reduce).toContain(`## ${section}`)
            }
        }
    })

    it('defaults to every template section except Timeline for English', () => {
        const reduce = reduceMessages('B4U6', 'outline', 'en').map(item => item.content).join('\n')
        expect(reduce).not.toContain('## Timeline')
        for (const section of EN_SECTIONS.filter(item => item !== 'Timeline')) {
            expect(reduce).toContain(`## ${section}`)
        }
        expect(reduce).toContain('mainly in English')
        expect(reduce).toContain('LOW-PRIORITY')
    })

    it('only outlines explicitly selected sections in template order', () => {
        const li = cls('理')
        const picked = reduceMessages('讲次', '提纲', 'zh', li, false, ['时间轴要点', '术语与定义']).map(item => item.content).join('\n')
        expect(picked).toContain('## 术语与定义')
        expect(picked).toContain('## 时间轴要点')
        expect(picked).not.toContain('## 本节速览')
        expect(picked.indexOf('## 术语与定义')).toBeLessThan(picked.indexOf('## 时间轴要点'))
        const noTimeline = reduceMessages('讲次', '提纲', 'zh', li, false, ['术语与定义']).map(item => item.content).join('\n')
        expect(noTimeline).not.toContain('时间轴要点')
        const en = reduceMessages('B4U6', 'outline', 'en', undefined, false, ['New Words & Phrases', 'Timeline']).map(item => item.content).join('\n')
        expect(en).toContain('## New Words & Phrases')
        expect(en).toContain('## Timeline')
        expect(en).not.toContain('## Overview')
        const enNoTimeline = reduceMessages('B4U6', 'outline', 'en', undefined, false, ['Skills & Techniques']).map(item => item.content).join('\n')
        expect(enNoTimeline).toContain('## Skills & Techniques')
        expect(enNoTimeline).not.toContain('Timeline')
    })

    it('falls back to the default sections when the selection is empty or invalid', () => {
        for (const sections of [[], ['不存在的小节']]) {
            const zh = reduceMessages('讲次', '提纲', 'zh', cls('理'), false, sections).map(item => item.content).join('\n')
            expect(zh).toContain('## 本节速览')
            expect(zh).toContain('## 术语与定义')
            expect(zh).not.toContain('时间轴要点')
            const en = reduceMessages('B4U6', 'outline', 'en', undefined, false, sections).map(item => item.content).join('\n')
            expect(en).toContain('## Overview')
            expect(en).not.toContain('## Timeline')
        }
    })

    it('ignores the selected sections in quick mode', () => {
        const quick = reduceMessages('讲', '提纲', 'zh', undefined, true, ['时间轴要点']).map(item => item.content).join('\n')
        expect(quick).toContain('快速要点模式')
        expect(quick).not.toContain('## 时间轴要点')
        expect(quick).not.toContain('## 本节速览')
    })

    it('generateNotes forwards the Chinese family selection to the final reduce', async () => {
        const fake = fakeLlm(50)
        await generateNotes('讲次', [{text: '今天我们讲极限的定义'}], fake.llm, {}, cls('理'), false, {
            '理': ['术语与定义'],
            '通用': ['本节速览'],
            en: ['Overview']
        })
        const final = fake.calls[fake.calls.length - 2].map(item => item.content).join('\n')
        expect(final).toContain('## 术语与定义')
        expect(final).not.toContain('## 本节速览')
        expect(final).not.toContain('时间轴要点')
    })

    it('generateNotes forwards the English selection to the final reduce', async () => {
        const fake = fakeLlm(50)
        await generateNotes('B4U6', [{text: 'The Healing Power of Nature: cities keep the body on guard and the mind switched on.'}], fake.llm, {}, cls('通用'), false, {
            '通用': ['本节速览'],
            en: ['Skills & Techniques']
        })
        const final = fake.calls[fake.calls.length - 2].map(item => item.content).join('\n')
        expect(final).toContain('## Skills & Techniques')
        expect(final).not.toContain('## Overview')
        expect(final).not.toContain('Timeline')
    })
})

describe('markdownFileName', () => {
    it('cleans illegal characters, trims trailing dots and adds .md', async () => {
        const {markdownFileName} = await import('../src/App')
        expect(markdownFileName('第 3 讲: 极限 / 连续  <>?*. ')).toBe('第 3 讲 极限 连续.md')
        expect(markdownFileName('笔记...  ')).toBe('笔记.md')
        expect(markdownFileName('.hidden')).toBe('hidden.md')
        expect(markdownFileName('讲\u0001次')).toBe('讲 次.md')
        expect(markdownFileName('  :::   ')).toBe('课堂笔记.md')
        expect(markdownFileName('con')).toBe('_con.md')
        expect(markdownFileName('con.txt')).toBe('_con.txt.md')
        expect(markdownFileName('a'.repeat(100))).toBe('a'.repeat(80) + '.md')
        for (const title of ['a/b', 'C:\\x\\y', 'CON', 'con.txt', 'com1.notes', 'a'.repeat(200), '???', '  ', 'x. ']) {
            const name = markdownFileName(title)
            expect(name.endsWith('.md')).toBe(true)
            expect(name).not.toMatch(/[/\\\p{Cc}\p{Cf}]|^[. ]/u)
            expect(name).not.toMatch(/[<>:"|?*]|[. ]\.md$/)
            expect(name).not.toMatch(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i)
        }
    })
})

describe('near-duplicate slide dedupe', () => {
    it('computes bigram dice similarity', () => {
        expect(bigramDice('abcd', 'abcd')).toBe(1)
        expect(bigramDice('', 'abc')).toBe(0)
        expect(bigramDice('abcd', 'abce')).toBeGreaterThan(0.2)
        expect(bigramDice('abcd', 'wxyz')).toBe(0)
    })

    it('drops near-duplicate slides and keeps the longer text', () => {
        const base = 'Natural light and sound slow the body down and help the mind shift from alertness to rest. '.repeat(3)
        const slides = [
            {order: 1, seconds: 0, at: '00:00', imageUrl: 's1'},
            {order: 2, seconds: 30, at: '00:30', imageUrl: 's2'},
            {order: 3, seconds: 60, at: '01:00', imageUrl: 's3'}
        ]
        const ocr = {s1: base, s2: base + 'Soft fascination rests directed attention.', s3: 'The Modern Paradox and its two-sided crisis.'}
        const material = combineMaterial(slides, ocr, [])
        expect(material?.slideCount).toBe(2)
        const texts = material?.segments.map(s => s.text) ?? []
        expect(texts[0]).toContain('【课件第 2 页】')
        expect(texts[0]).toContain('Soft fascination rests directed attention.')
        expect(texts[1]).toBe('【课件第 3 页】The Modern Paradox and its two-sided crisis.')
    })
})
describe('quick mode', () => {
    it('measures readable length without markdown/LaTeX noise', () => {
        expect(readableLength('## 标题\n- **要点**：$x^2$')).toBeLessThan(20)
        expect(readableLength('a'.repeat(500))).toBe(500)
    })
    it('quick reduce prompt asks for at most 800 readable characters', () => {
        const messages = reduceMessages('讲', '提纲', 'zh', undefined, true)
        expect(messages[1].content).toContain('800')
        const en = reduceMessages('Lecture', 'outline', 'en', undefined, true)
        expect(en[1].content).toContain('2000')
    })
    it('quick map prompt is short and simplified', () => {
        const messages = mapMessages(1, 2, '素材', '讲', 'zh', undefined, true)
        expect(messages[1].content).toContain('120')
    })
})