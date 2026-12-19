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
