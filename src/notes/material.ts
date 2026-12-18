import type {PptSlide, TranscriptSegment} from '../api/types'

export interface MaterialSegment {
    at?: string
    text: string
}

export interface Material {
    source: 'ppt' | 'transcript'
    segments: MaterialSegment[]
    fingerprint: string
}

export function clock(totalSeconds: number): string {
    const seconds = Math.max(0, Math.floor(totalSeconds))
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    const s = seconds % 60
    const mm = String(m).padStart(2, '0')
    const ss = String(s).padStart(2, '0')
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export function fingerprint(segments: MaterialSegment[]): string {
    const joined = segments.map(segment => segment.text).join('\n')
    let hash = 2166136261
    for (let index = 0; index < joined.length; index++) {
        hash ^= joined.charCodeAt(index)
        hash = Math.imul(hash, 16777619)
    }
    return `${segments.length}-${joined.length}-${(hash >>> 0).toString(16)}`
}

export function pptMaterial(slides: PptSlide[]): Material | null {
    const segments: MaterialSegment[] = []
    for (const slide of slides) {
        const body = slide.text?.trim()
        if (!body) continue
        segments.push({
            ...(slide.at ? {at: slide.at} : {}),
            text: `第 ${slide.order} 页：${body}`
        })
    }
    if (!segments.length) return null
    return {source: 'ppt', segments, fingerprint: fingerprint(segments)}
}

export function transcriptMaterial(segments: TranscriptSegment[]): Material | null {
    const items: MaterialSegment[] = []
    for (const segment of segments) {
        const body = segment.text.trim()
        if (!body) continue
        items.push({at: clock(segment.start), text: body})
    }
    if (!items.length) return null
    return {source: 'transcript', segments: items, fingerprint: fingerprint(items)}
}

export function chooseMaterial(slides: PptSlide[], transcript: TranscriptSegment[]): Material | null {
    return pptMaterial(slides) ?? transcriptMaterial(transcript)
}
