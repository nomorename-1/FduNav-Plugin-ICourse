import {describe, expect, it} from 'vitest'
import {needsBoardRecognition} from '../src/notes/board'

const transcript = '今天讲佛学思想中国化与中华传统文化'
const goodPpt = ['佛学思想中国化', '中华传统文化']

describe('needsBoardRecognition', () => {
    it('always recognizes the board in force mode', () => {
        expect(needsBoardRecognition({boardMode: 'force', slideCount: 3, pptTexts: goodPpt, transcriptText: transcript, threshold: 0.3})).toBe(true)
        expect(needsBoardRecognition({boardMode: 'force', slideCount: 0, pptTexts: [], transcriptText: '', threshold: 0.3})).toBe(true)
    })

    it('skips the board when auto mode sees relevant, varied PPT text', () => {
        expect(needsBoardRecognition({boardMode: 'auto', slideCount: 2, pptTexts: goodPpt, transcriptText: transcript, threshold: 0.3})).toBe(false)
    })

    it('recognizes the board when auto mode sees low relevance', () => {
        expect(needsBoardRecognition({
            boardMode: 'auto',
            slideCount: 1,
            pptTexts: ['本科课程评教提醒 教室分布 录制操作演示'],
            transcriptText: transcript,
            threshold: 0.3
        })).toBe(true)
    })

    it('recognizes the board when auto mode sees heavily repeated PPT text', () => {
        const repeated = Array.from({length: 25}, () => '佛学思想中国化')
        expect(needsBoardRecognition({boardMode: 'auto', slideCount: 25, pptTexts: repeated, transcriptText: transcript, threshold: 0.3})).toBe(true)
        expect(needsBoardRecognition({boardMode: 'auto', slideCount: 19, pptTexts: repeated.slice(0, 19), transcriptText: transcript, threshold: 0.3})).toBe(false)
    })

    it('recognizes the board when auto mode sees no PPT text', () => {
        expect(needsBoardRecognition({boardMode: 'auto', slideCount: 0, pptTexts: [], transcriptText: transcript, threshold: 0.3})).toBe(true)
        expect(needsBoardRecognition({boardMode: 'auto', slideCount: 3, pptTexts: ['', '  ', ''], transcriptText: transcript, threshold: 0.3})).toBe(true)
    })

    it('does not trigger on relevance when the transcript is empty', () => {
        expect(needsBoardRecognition({boardMode: 'auto', slideCount: 2, pptTexts: goodPpt, transcriptText: '', threshold: 0.3})).toBe(false)
        const repeated = Array.from({length: 25}, () => '佛学思想中国化')
        expect(needsBoardRecognition({boardMode: 'auto', slideCount: 25, pptTexts: repeated, transcriptText: '', threshold: 0.3})).toBe(true)
    })
})
