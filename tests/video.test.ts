import {describe, expect, it} from 'vitest'
import {sampleTimes} from '../src/notes/video'
import {normalizeVideoSettings, VIDEO_DEFAULTS} from '../src/store'
import {combineMaterial} from '../src/notes/material'
import {buildVisionMessages, parseBoardRegion} from '../src/notes/vision'
import {isReadableText, readableRatio, usefulCharCount} from '../src/notes/readability'
import {aggregateRelevance, relevanceScore, relevanceTerms} from '../src/notes/relevance'

describe('sampleTimes', () => {
    it('samples from half a step and caps at maxFrames', () => {
        expect(sampleTimes(100, 20, 10)).toEqual([10, 30, 50, 70, 90])
        expect(sampleTimes(100, 20, 3).length).toBe(3)
        const spread = sampleTimes(9745, 20, 120)
        expect(spread.length).toBe(120)
        expect(spread[spread.length - 1]).toBeGreaterThan(9000)
        expect(sampleTimes(0, 20, 10)).toEqual([])
        expect(sampleTimes(-5, 20, 10)).toEqual([])
    })
})

describe('normalizeVideoSettings', () => {
    it('keeps valid values and falls back to defaults for invalid ones', () => {
        expect(normalizeVideoSettings(undefined)).toEqual(VIDEO_DEFAULTS)
        expect(normalizeVideoSettings({enabled: true, mode: 'vision', scope: 'full', intervalSec: 30, width: 960, maxFrames: 50}))
            .toEqual({enabled: true, mode: 'vision', scope: 'full', relevance: 0.15, intervalSec: 30, width: 960, maxFrames: 50})
        expect(normalizeVideoSettings({relevance: 0.05}).relevance).toBe(0.05)
        expect(normalizeVideoSettings({relevance: 2}).relevance).toBe(0.15)
        expect(normalizeVideoSettings({enabled: 'yes', mode: 'bogus', scope: 'x', intervalSec: 1, width: 111, maxFrames: 9999}))
            .toEqual(VIDEO_DEFAULTS)
    })

    it('defaults to auto + board crop + 60 frames and migrates the legacy vision flag', () => {
        expect(VIDEO_DEFAULTS.mode).toBe('auto')
        expect(VIDEO_DEFAULTS.scope).toBe('board')
        expect(VIDEO_DEFAULTS.maxFrames).toBe(60)
        expect(normalizeVideoSettings({vision: true}).mode).toBe('vision')
        expect(normalizeVideoSettings({vision: false}).mode).toBe('ocr')
        expect(normalizeVideoSettings({}).mode).toBe('auto')
    })
})

describe('readability', () => {
    it('counts letters, digits and CJK only', () => {
        expect(usefulCharCount('Hello 世界 123，。')).toBe(10)
    })
    it('treats text with at least 20 useful chars as readable', () => {
        expect(isReadableText('x'.repeat(20))).toBe(true)
        expect(isReadableText('x'.repeat(19))).toBe(false)
        expect(readableRatio(['a'.repeat(20), 'b', 'c'.repeat(20), ''])).toBe(0.5)
    })
})


describe('video frame material', () => {
    it('uses the 视频帧 label as the slide prefix', () => {
        const slides = [{order: 1, seconds: 90, at: '01:30', imageUrl: 'video:90', text: '注意力机制', label: '视频帧 01:30'}]
        const material = combineMaterial(slides, {}, [])
        expect(material?.segments[0].text).toBe('【视频帧 01:30】注意力机制')
    })
})
describe('vision messages', () => {
    it('sends the frame as a data-url image part with a text context', () => {
        const messages = buildVisionMessages('data:image/jpeg;base64,AAAA', '第 1 帧')
        expect(messages[0].role).toBe('system')
        const content = messages[1].content
        expect(Array.isArray(content)).toBe(true)
        if (Array.isArray(content)) {
            expect(content[0]).toEqual({type: 'text', text: '第 1 帧'})
            expect(content[1]).toEqual({type: 'image_url', image_url: {url: 'data:image/jpeg;base64,AAAA'}})
        }
    })
})
describe('relevance', () => {
    it('extracts CJK bigrams and latin words', () => {
        const terms = relevanceTerms('佛学思想 Hello world 123')
        expect(terms.has('佛学')).toBe(true)
        expect(terms.has('思想')).toBe(true)
        expect(terms.has('hello')).toBe(true)
        expect(terms.has('123')).toBe(false)
    })

    it('scores shared terms against the transcript', () => {
        const transcript = relevanceTerms('今天讲佛学思想中国化与中华传统文化')
        expect(relevanceScore('佛学思想中国化', transcript)).toBeGreaterThan(0.5)
        expect(relevanceScore('本科课程评教提醒 教室分布 录制操作演示', transcript)).toBe(0)
    })

    it('aggregates per-text relevance and returns 0 for empty input', () => {
        const transcript = '佛学思想中国化与中华传统文化'
        expect(aggregateRelevance([], transcript)).toBe(0)
        expect(aggregateRelevance(['佛学思想中国化'], transcript)).toBeGreaterThan(0.4)
    })
})

describe('parseBoardRegion', () => {
    it('parses the 0-1000 JSON box into a normalised region', () => {
        const region = parseBoardRegion('\u0060\u0060\u0060json\n{"x":100,"y":50,"w":800,"h":400}\n\u0060\u0060\u0060')
        expect(region).not.toBeNull()
        expect(region!.x).toBeCloseTo(0.1)
        expect(region!.y).toBeCloseTo(0.05)
        expect(region!.width).toBeCloseTo(0.8)
        expect(region!.height).toBeCloseTo(0.4)
    })
    it('returns null for missing or tiny boxes', () => {
        expect(parseBoardRegion('no json here')).toBeNull()
        expect(parseBoardRegion('{"x":0,"y":0,"w":50,"h":50}')).toBeNull()
        expect(parseBoardRegion('{"x":"bad","y":0,"w":500,"h":500}')).toBeNull()
    })
})
