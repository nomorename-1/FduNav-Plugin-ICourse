import {mathSignalRatio, uniqueTextRatio} from './readability'
import {relevanceTerms} from './relevance'

export const REPEAT_UNIQUE_RATIO = 0.2
export const MATH_SIGNAL_MIN = 0.005
export const TITLE_MIN_BIGRAMS = 2

const MATH_TITLE = /微积分|线性代数|高等数学|数学分析|概率|数理统计|离散数学|常微分|偏微分|复变|数值分析|运筹|最优化|抽象代数|拓扑|泛函|实变|随机过程|统计学|数论|几何|代数|数学/

export function isMathCourseTitle(title: string): boolean {
    return MATH_TITLE.test(title)
}

export function titleCoverage(texts: string[], title: string): number | null {
    const titleTerms = relevanceTerms(title)
    if (!titleTerms.size) return null
    const textTerms = relevanceTerms(texts.join(' '))
    let hit = 0
    for (const term of titleTerms) if (textTerms.has(term)) hit++
    return hit / titleTerms.size
}

export function checkCoursewareSignals(input: {texts: string[]; title?: string; full: boolean}): {pass: boolean; reason?: 'repeat' | 'title' | 'math'} {
    const {texts, title, full} = input
    if (!full) return {pass: true}
    if (texts.length >= 20 && uniqueTextRatio(texts) < REPEAT_UNIQUE_RATIO) return {pass: false, reason: 'repeat'}
    if (title) {
        if (relevanceTerms(title).size >= TITLE_MIN_BIGRAMS && titleCoverage(texts, title) === 0) return {pass: false, reason: 'title'}
        if (isMathCourseTitle(title) && mathSignalRatio(texts) < MATH_SIGNAL_MIN) return {pass: false, reason: 'math'}
    }
    return {pass: true}
}
