import type {PptSlide, TranscriptSegment} from '../api/types'

export interface MaterialSegment {
    at?: string
    text: string
}

export type MaterialSource = 'ppt' | 'transcript' | 'mixed'

export interface Material {
    source: MaterialSource
    segments: MaterialSegment[]
    fingerprint: string
    slideCount: number
    speechCount: number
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

function clockToSeconds(value: string | undefined): number {
    if (!value) return 0
    const parts = value.split(':').map(Number)
    if (parts.some(part => !Number.isFinite(part))) return 0
    return parts.reduce((sum, part) => sum * 60 + part, 0)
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
            text: `【课件第 ${slide.order} 页】${body}`
        })
    }
    if (!segments.length) return null
    return {source: 'ppt', segments, fingerprint: fingerprint(segments), slideCount: segments.length, speechCount: 0}
}

export function transcriptMaterial(segments: TranscriptSegment[]): Material | null {
    const items: MaterialSegment[] = []
    for (const segment of segments) {
        const body = segment.text.trim()
        if (!body) continue
        items.push({at: clock(segment.start), text: body})
    }
    if (!items.length) return null
    return {source: 'transcript', segments: items, fingerprint: fingerprint(items), slideCount: 0, speechCount: items.length}
}

export function combineMaterial(slides: PptSlide[], ocrText: Record<string, string>, transcript: TranscriptSegment[]): Material | null {
    const events: {seconds: number; at?: string; text: string; slide: boolean}[] = []
    for (const slide of slides) {
        const body = (ocrText[slide.imageUrl] ?? slide.text ?? '').trim()
        if (!body) continue
        events.push({
            seconds: slide.seconds ?? clockToSeconds(slide.at),
            ...(slide.at ? {at: slide.at} : {}),
            slide: true,
            text: `【课件第 ${slide.order} 页】${body}`
        })
    }
    for (const segment of transcript) {
        const body = segment.text.trim()
        if (!body) continue
        events.push({seconds: segment.start, at: clock(segment.start), slide: false, text: body})
    }
    if (!events.length) return null
    events.sort((left, right) => left.seconds - right.seconds)
    const slideCount = events.filter(event => event.slide).length
    const speechCount = events.length - slideCount
    const segments: MaterialSegment[] = events.map(event => ({
        ...(event.at ? {at: event.at} : {}),
        text: event.text
    }))
    const source: MaterialSource = slideCount > 0 ? (speechCount > 0 ? 'mixed' : 'ppt') : 'transcript'
    return {source, segments, fingerprint: fingerprint(segments), slideCount, speechCount}
}
