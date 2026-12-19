import {describe, expect, it} from 'vitest'
import {sampleTimes} from '../src/notes/video'
import {normalizeVideoSettings, VIDEO_DEFAULTS} from '../src/store'
import {combineMaterial} from '../src/notes/material'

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
        expect(normalizeVideoSettings({enabled: true, intervalSec: 30, width: 960, maxFrames: 50}))
            .toEqual({enabled: true, intervalSec: 30, width: 960, maxFrames: 50})
        expect(normalizeVideoSettings({enabled: 'yes', intervalSec: 1, width: 111, maxFrames: 9999}))
            .toEqual(VIDEO_DEFAULTS)
    })
})

describe('video frame material', () => {
    it('uses the 视频帧 label as the slide prefix', () => {
        const slides = [{order: 1, seconds: 90, at: '01:30', imageUrl: 'video:90', text: '注意力机制', label: '视频帧 01:30'}]
        const material = combineMaterial(slides, {}, [])
        expect(material?.segments[0].text).toBe('【视频帧 01:30】注意力机制')
    })
})