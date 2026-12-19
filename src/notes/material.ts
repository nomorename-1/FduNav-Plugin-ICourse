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

const filler = /^(?:嗯+|啊+|呃+|哦+|噢+|哎+|唉+|好+|好的|对+|是的|行|ok|okay|yeah|yes|no|so|um|uh|mm|hmm|所以|然后|那个|这个|就是|什么|怎么)$/i

export function normalizeForDedupe(text: string): string {
    return text.replace(/\s+/g, '').replace(/[，。、；：！？,.!?;:"'“”‘’()（）]/g, '').toLowerCase()
}

export function isFillerSegment(text: string): boolean {
    const compact = text.replace(/\s+/g, '').replace(/[，。、；：！？,.!?;:]/g, '')
    if (!compact) return true
    if (compact.length <= 1) return true
    return compact.length <= 4 && filler.test(compact)
}

export const SLIDE_SIMILARITY = 0.9

export function bigramDice(left: string, right: string): number {
    if (!left || !right) return 0
    if (left === right) return 1
    if (left.length < 2 || right.length < 2) return 0
    const grams = (text: string) => {
        const map = new Map<string, number>()
        for (let index = 0; index < text.length - 1; index++) {
            const gram = text.slice(index, index + 2)
            map.set(gram, (map.get(gram) ?? 0) + 1)
        }
        return map
    }
    const a = grams(left)
    const b = grams(right)
    let shared = 0
    for (const [gram, count] of a) {
        const other = b.get(gram)
        if (other) shared += Math.min(count, other)
    }
    return (2 * shared) / (left.length - 1 + right.length - 1)
}

export interface CleanedTranscript {
    segments: TranscriptSegment[]
    removed: number
}

export function cleanTranscript(segments: TranscriptSegment[]): CleanedTranscript {
    const kept: TranscriptSegment[] = []
    let removed = 0
    let lastKey = ''
    for (const segment of segments) {
        const body = segment.text.trim()
        if (!body || isFillerSegment(body)) {
            removed++
            continue
        }
        const key = normalizeForDedupe(body)
        if (key && key === lastKey) {
            removed++
            continue
        }
        lastKey = key
        kept.push(segment)
    }
    return {segments: kept, removed}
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

function slideLabel(slide: PptSlide): string {
    return `【${slide.label ? slide.label : `课件第 ${slide.order} 页`}】`
}

export function pptMaterial(slides: PptSlide[]): Material | null {
    const segments: MaterialSegment[] = []
    for (const slide of slides) {
        const body = slide.text?.trim()
        if (!body) continue
        segments.push({
            ...(slide.at ? {at: slide.at} : {}),
            text: `${slideLabel(slide)}${body}`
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
    const seenSlides: {key: string; index: number}[] = []
    for (const slide of slides) {
        const body = (ocrText[slide.imageUrl] ?? slide.text ?? '').trim()
        if (!body) continue
        const slideKey = normalizeForDedupe(body)
        if (slideKey) {
            const match = seenSlides.find(item => item.key === slideKey || bigramDice(item.key, slideKey) >= SLIDE_SIMILARITY)
            if (match) {
                if (slideKey.length > match.key.length * 1.1) {
                    events[match.index] = {
                        ...events[match.index],
                        ...(slide.at ? {at: slide.at} : {}),
                        seconds: slide.seconds ?? clockToSeconds(slide.at),
                        text: `${slideLabel(slide)}${body}`
                    }
                    match.key = slideKey
                }
                continue
            }
            seenSlides.push({key: slideKey, index: events.length})
        }
        events.push({
            seconds: slide.seconds ?? clockToSeconds(slide.at),
            ...(slide.at ? {at: slide.at} : {}),
            slide: true,
            text: `${slideLabel(slide)}${body}`
        })
    }
    for (const segment of cleanTranscript(transcript).segments) {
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
