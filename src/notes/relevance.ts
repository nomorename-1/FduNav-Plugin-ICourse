export const RELEVANCE_THRESHOLD = 0.15

export function relevanceTerms(text: string): Set<string> {
    const set = new Set<string>()
    const cjk = text.replace(/[^\u4e00-\u9fff]/g, '')
    for (let index = 0; index + 1 < cjk.length; index++) set.add(cjk.slice(index, index + 2))
    for (const word of text.toLowerCase().match(/[a-z]{3,}/g) || []) set.add(word)
    return set
}

export function relevanceScore(text: string, transcriptTerms: Set<string>): number {
    const terms = relevanceTerms(text)
    if (!terms.size) return 0
    let hit = 0
    for (const term of terms) if (transcriptTerms.has(term)) hit++
    return hit / terms.size
}

export function aggregateRelevance(texts: string[], transcript: string): number {
    const terms = relevanceTerms(transcript)
    if (!texts.length || !terms.size) return 0
    let sum = 0
    for (const text of texts) sum += relevanceScore(text, terms)
    return sum / texts.length
}
