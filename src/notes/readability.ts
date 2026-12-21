export function usefulCharCount(text: string): number {
    return (text.match(/[A-Za-z0-9\u4e00-\u9fff]/g) || []).length
}

export function isReadableText(text: string, min = 20): boolean {
    return usefulCharCount(text) >= min
}

export function readableRatio(texts: string[]): number {
    if (!texts.length) return 0
    let readable = 0
    for (const text of texts) if (isReadableText(text)) readable++
    return readable / texts.length
}

export function uniqueTextRatio(texts: string[]): number {
    if (!texts.length) return 0
    const unique = new Set<string>()
    for (const text of texts) {
        const normalized = text.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '').toLowerCase()
        if (normalized) unique.add(normalized)
    }
    return unique.size / texts.length
}

export function mathSignalRatio(texts: string[]): number {
    let symbols = 0
    let chars = 0
    for (const text of texts) {
        symbols += (text.match(/[=≤≥≠≈∞∑∏∫√±∂∇∈∉⊂⊃∪∩×÷^_{}$\\]/g) || []).length
        chars += text.replace(/\s/g, '').length
    }
    return chars ? symbols / chars : 0
}
