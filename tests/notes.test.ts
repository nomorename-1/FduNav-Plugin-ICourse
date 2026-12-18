import {describe, expect, it} from 'vitest'
import type {PluginLlmMessage} from '@fdunav/sdk'
import {chunkSegments} from '../src/notes/chunk'
import {generateNotes} from '../src/notes/generate'
import {chooseMaterial, clock, fingerprint, pptMaterial, transcriptMaterial} from '../src/notes/material'
import {mapMessages, mergeMessages, reduceMessages} from '../src/notes/prompts'
import {noteKey} from '../src/store'

describe('material', () => {
    const slides = [
        {order: 1, imageUrl: 'https://icourse.fudan.edu.cn/ppt/a/1.jpg', text: '极限的定义'},
        {order: 2, imageUrl: 'https://icourse.fudan.edu.cn/ppt/a/2.jpg'}
    ]
    const transcript = [
        {start: 5, end: 10, text: '第一段'},
        {start: 65, end: 70, text: '第二段'}
    ]

    it('prefers PPT text when present', () => {
        const material = chooseMaterial(slides, transcript)
        expect(material?.source).toBe('ppt')
        expect(material?.segments).toEqual([{text: '第 1 页：极限的定义'}])
    })

    it('falls back to the transcript when slides have no text', () => {
        const material = chooseMaterial([{order: 1, imageUrl: 'https://icourse.fudan.edu.cn/ppt/a/1.jpg'}], transcript)
        expect(material?.source).toBe('transcript')
        expect(material?.segments).toEqual([
            {at: '00:05', text: '第一段'},
            {at: '01:05', text: '第二段'}
        ])
    })

    it('returns null when there is no usable material', () => {
        expect(chooseMaterial([], [])).toBeNull()
    })

    it('formats clocks and fingerprints stably', () => {
        expect(clock(0)).toBe('00:00')
        expect(clock(65)).toBe('01:05')
        expect(clock(3725)).toBe('1:02:05')
        expect(fingerprint([{text: 'a'}])).toBe(fingerprint([{text: 'a'}]))
        expect(fingerprint([{text: 'a'}])).not.toBe(fingerprint([{text: 'b'}]))
        expect(pptMaterial([])).toBeNull()
        expect(transcriptMaterial([])).toBeNull()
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
    it('maps each chunk then reduces to the final note', async () => {
        const fake = fakeLlm(50)
        const progress: string[] = []
        const result = await generateNotes('讲次', [{text: '素材'}], fake.llm, {
            onProgress: info => progress.push(info.phase)
        })
        expect(fake.calls).toHaveLength(2)
        expect(fake.calls[0][1].content).toContain('第 1/1 段')
        expect(fake.calls[1][1].content).toContain('## 本节概览')
        expect(result).toHaveLength(50)
        expect(progress).toEqual(['map', 'final'])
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
