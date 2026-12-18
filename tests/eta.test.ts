import {describe, expect, it} from 'vitest'
import {estimateRemaining, formatEta} from '../src/notes/eta'

describe('formatEta', () => {
    it('formats durations for the progress line', () => {
        expect(formatEta(0)).toBe('')
        expect(formatEta(3000)).toBe('几秒')
        expect(formatEta(20000)).toBe('20 秒')
        expect(formatEta(120000)).toBe('2 分钟')
        expect(formatEta(125000)).toBe('2 分 5 秒')
    })
})

describe('estimateRemaining', () => {
    it('estimates the whole run when nothing has completed yet', () => {
        expect(estimateRemaining(1000, 0, 10, 0)).toBe(10000)
        expect(estimateRemaining(1000, 0, 10, 30000)).toBe(40000)
        expect(estimateRemaining(0, 0, 10, 0)).toBeNull()
        expect(estimateRemaining(0, 0, 10, 30000)).toBe(30000)
    })

    it('returns null or tail when all units are done', () => {
        expect(estimateRemaining(1000, 10, 10, 0)).toBeNull()
        expect(estimateRemaining(1000, 10, 10, 30000)).toBe(30000)
    })

    it('multiplies the measured unit cost by remaining units', () => {
        expect(estimateRemaining(1000, 4, 10, 0)).toBe(6000)
        expect(estimateRemaining(1000, 4, 10, 30000)).toBe(36000)
        expect(estimateRemaining(1000, 9, 10, 30000)).toBe(31000)
    })
})
