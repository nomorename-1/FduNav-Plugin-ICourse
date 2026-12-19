import {describe, expect, it} from 'vitest'
import {sampleTimes} from '../src/notes/video'
import {normalizeVideoSettings, VIDEO_DEFAULTS} from '../src/store'
import {combineMaterial} from '../src/notes/material'
import {buildVisionMessages} from '../src/notes/vision'
import {isReadableText, readableRatio, usefulCharCount} from '../src/notes/readability'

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
            .toEqual({enabled: true, mode: 'vision', scope: 'full', intervalSec: 30, width: 960, maxFrames: 50})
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