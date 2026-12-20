export const QUICK_TEXT_LIMIT = 800
export const QUICK_TEXT_LIMIT_EN = 2000
export const QUICK_MAX_OCR_SLIDES = 30
export const QUICK_MAX_FRAMES = 20

export function readableLength(markdown: string): number {
    const text = markdown
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\\[a-zA-Z]+/g, ' ')
        .replace(/[#>*_`~^{}|\\]/g, ' ')
        .replace(/\s+/g, '')
    return [...text].length
}
