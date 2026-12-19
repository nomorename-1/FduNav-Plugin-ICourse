import {describe, expect, it} from 'vitest'
import type {PluginLlmMessage} from '@fdunav/sdk'
import {chunkSegments} from '../src/notes/chunk'
import {generateNotes} from '../src/notes/generate'
import {bigramDice, cleanTranscript, clock, combineMaterial, fingerprint, pptMaterial, transcriptMaterial} from '../src/notes/material'
import {cleanOcrText} from '../src/notes/ocr-text'
import {detectNoteLanguage, mapMessages, mergeMessages, reduceMessages} from '../src/notes/prompts'
import {readableLength} from '../src/notes/quick'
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

describe('cleanOcrText', () => {
    it('trims lines, collapses spaces and drops empty lines', () => {
        expect(cleanOcrText('  定 义   域\n\n  值域  \r\n ')).toBe('定 义 域\n值域')
        expect(cleanOcrText('x'.repeat(5000))).toHaveLength(4000)
    })
})

describe('chunkSegments', () => {
    it('splits at segment boundaries and keeps timestamps', () => {
        const chunks = chunkSegments([{at: '00:01', text: 'abcd'}, {text: 'xy'}], 12)
        expect(chunks).toEqual(['[00:01] abcd', 'xy'])
    })

    it('hard-splits an oversized segment', () => {
        const chunks = chunkSegments([{text: 'x'.repeat(25)}], 10)
        expect(chunks).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)])
    })
})

describe('prompts', () => {
    it('builds valid message lists within host limits', () => {
        for (const messages of [mapMessages(1, 2, 'x'.repeat(12000), '讲次'), mergeMessages('讲次', 'x'.repeat(20000)), reduceMessages('讲次', 'x'.repeat(20000))]) {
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
        expect(reduce).toContain('定理与公式')
        expect(reduce).toContain('推导')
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
        expect(fake.calls).toHaveLength(2)
        expect(fake.calls[0][1].content).toContain('第 1/1 段')
        expect(fake.calls[1][1].content).toContain('## 本节速览')
        expect(result).toHaveLength(50)
        expect(progress).toEqual(['map', 'final'])
        expect(outlines).toEqual(['1:50'])
    })

    it('adds merge rounds when outlines exceed the reduce budget', async () => {
        const fake = fakeLlm(8000)
        const segments = [{text: 'a'.repeat(12000)}, {text: 'b'.repeat(12000)}, {text: 'c'.repeat(12000)}]
        const progress: string[] = []
        await generateNotes('讲次', segments, fake.llm, {onProgress: info => progress.push(info.phase)})
        expect(progress.filter(phase => phase === 'map')).toHaveLength(3)
        expect(progress.filter(phase => phase === 'merge').length).toBeGreaterThan(0)
        expect(progress[progress.length - 1]).toBe('final')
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
    it('quick reduce prompt asks for at most 500 readable characters', () => {
        const messages = reduceMessages('讲', '提纲', 'zh', undefined, true)
        expect(messages[1].content).toContain('500')
        const en = reduceMessages('Lecture', 'outline', 'en', undefined, true)
        expect(en[1].content).toContain('500')
    })
    it('quick map prompt is short and simplified', () => {
        const messages = mapMessages(1, 2, '素材', '讲', 'zh', undefined, true)
        expect(messages[1].content).toContain('120')
    })
})
