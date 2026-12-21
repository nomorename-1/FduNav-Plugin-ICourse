import {describe, expect, it} from 'vitest'
import {checkCoursewareSignals, isMathCourseTitle, MATH_SIGNAL_MIN, REPEAT_UNIQUE_RATIO, TITLE_MIN_BIGRAMS, titleCoverage} from '../src/notes/courseware'
import {mathSignalRatio, uniqueTextRatio} from '../src/notes/readability'

describe('courseware signals', () => {
    it('measures the ratio of distinct normalized texts', () => {
        expect(uniqueTextRatio([])).toBe(0)
        expect(uniqueTextRatio(['A b!', 'ab', 'C'])).toBeCloseTo(2 / 3)
        expect(uniqueTextRatio(['!!!', '??', 'ok'])).toBeCloseTo(1 / 3)
        expect(uniqueTextRatio(['  ', '***'])).toBe(0)
    })

    it('measures the ratio of math symbols among non-whitespace chars', () => {
        expect(mathSignalRatio([])).toBe(0)
        expect(mathSignalRatio(['   ', '\n'])).toBe(0)
        expect(mathSignalRatio(['x = 1 + 2'])).toBeCloseTo(0.2)
        expect(mathSignalRatio(['∫ f(x) dx = F(x) + C'])).toBeCloseTo(2 / 14)
    })

    it('computes title bigram coverage and returns null for empty title terms', () => {
        expect(titleCoverage(['微积分基本定理'], '微积分AⅠ')).toBe(1)
        expect(titleCoverage(['线性代数与几何'], '微积分AⅠ')).toBe(0)
        expect(titleCoverage(['anything'], '')).toBeNull()
        expect(titleCoverage(['anything'], '的与和')).toBeNull()
        expect(titleCoverage([], '微积分AⅠ')).toBe(0)
    })

    it('recognizes math course titles', () => {
        expect(isMathCourseTitle('微积分AⅠ')).toBe(true)
        expect(isMathCourseTitle('线性代数')).toBe(true)
        expect(isMathCourseTitle('概率论与数理统计')).toBe(true)
        expect(isMathCourseTitle('大学英语')).toBe(false)
        expect(isMathCourseTitle('程序设计')).toBe(false)
    })

    it('skips every gate for shallow judgment', () => {
        const texts = Array.from({length: 30}, () => '本科课程评教提醒')
        expect(checkCoursewareSignals({texts, title: '微积分AⅠ', full: false})).toEqual({pass: true})
    })

    it('rejects highly repeated pages only at 20 pages or more', () => {
        const texts = Array.from({length: 25}, (_, i) => `普通文本第${i % 4}页`)
        expect(uniqueTextRatio(texts)).toBeCloseTo(4 / 25)
        expect(checkCoursewareSignals({texts, full: true})).toEqual({pass: false, reason: 'repeat'})
        expect(checkCoursewareSignals({texts: texts.slice(0, 19), full: true})).toEqual({pass: true})
        expect(REPEAT_UNIQUE_RATIO).toBe(0.2)
    })

    it('rejects full pages with zero title coverage when the title has enough bigrams', () => {
        const texts = Array.from({length: 20}, (_, i) => `第${i}讲 微分方程 = ∫ f dx = y`)
        expect(uniqueTextRatio(texts)).toBe(1)
        expect(checkCoursewareSignals({texts, title: '微积分AⅠ', full: true})).toEqual({pass: false, reason: 'title'})
        expect(TITLE_MIN_BIGRAMS).toBe(2)
    })

    it('rejects math course pages that carry no math symbols', () => {
        const texts = Array.from({length: 20}, (_, i) => `第${i}节 微积分 积分定理 复习`)
        expect(checkCoursewareSignals({texts, title: '微积分AⅠ', full: true})).toEqual({pass: false, reason: 'math'})
        expect(MATH_SIGNAL_MIN).toBe(0.005)
    })

    it('lets normal pages pass', () => {
        const math = Array.from({length: 20}, (_, i) => `第${i}节 微积分 积分定理 = ∫ f(x) dx`)
        expect(checkCoursewareSignals({texts: math, title: '微积分AⅠ', full: true})).toEqual({pass: true})
        const code = Array.from({length: 20}, (_, i) => `第${i}讲 程序设计 循环结构`)
        expect(checkCoursewareSignals({texts: code, title: '程序设计', full: true})).toEqual({pass: true})
        const untitled = Array.from({length: 20}, (_, i) => `第${i}页 内容`)
        expect(checkCoursewareSignals({texts: untitled, full: true})).toEqual({pass: true})
    })
})
