import {REPEAT_UNIQUE_RATIO} from './courseware'
import {aggregateRelevance} from './relevance'
import {uniqueTextRatio} from './readability'

export function needsBoardRecognition(input: {
    boardMode: 'auto' | 'force'
    slideCount: number
    pptTexts: string[]
    transcriptText: string
    threshold: number
}): boolean {
    if (input.boardMode === 'force') return true
    const texts = input.pptTexts.filter(text => text.trim().length > 0)
    if (input.slideCount === 0 || texts.length === 0) return true
    if (texts.length >= 20 && uniqueTextRatio(texts) < REPEAT_UNIQUE_RATIO) return true
    if (input.transcriptText.trim() && aggregateRelevance(texts, input.transcriptText) < input.threshold) return true
    return false
}
