import type {PluginClient} from '@fdunav/sdk'

export type VideoMode = 'auto' | 'ocr' | 'vision'
export type VisionScope = 'board' | 'full'

export interface VideoSettings {
    enabled: boolean
    mode: VideoMode
    scope: VisionScope
    relevance: number
    intervalSec: number
    width: number
    maxFrames: number
}

export const VIDEO_DEFAULTS: VideoSettings = {enabled: false, mode: 'auto', scope: 'board', relevance: 0.15, intervalSec: 20, width: 1280, maxFrames: 60}

export function normalizeVideoSettings(value: unknown): VideoSettings {
    const raw = (value && typeof value === 'object' ? value : {}) as Partial<VideoSettings> & {vision?: boolean}
    const interval = Number(raw.intervalSec)
    const width = Number(raw.width)
    const maxFrames = Number(raw.maxFrames)
    const mode: VideoMode = raw.mode === 'ocr' || raw.mode === 'vision' || raw.mode === 'auto'
        ? raw.mode
        : (typeof raw.vision === 'boolean' ? (raw.vision ? 'vision' : 'ocr') : VIDEO_DEFAULTS.mode)
    return {
        enabled: raw.enabled === true,
        mode,
        scope: raw.scope === 'board' || raw.scope === 'full' ? raw.scope : VIDEO_DEFAULTS.scope,
        relevance: typeof raw.relevance === 'number' && Number.isFinite(raw.relevance) && raw.relevance >= 0 && raw.relevance <= 1
            ? Math.round(raw.relevance * 100) / 100 : VIDEO_DEFAULTS.relevance,
        intervalSec: Number.isFinite(interval) && interval >= 5 && interval <= 120 ? Math.round(interval) : VIDEO_DEFAULTS.intervalSec,
        width: width === 640 || width === 960 || width === 1280 ? width : VIDEO_DEFAULTS.width,
        maxFrames: Number.isFinite(maxFrames) && maxFrames >= 10 && maxFrames <= 400 ? Math.round(maxFrames) : VIDEO_DEFAULTS.maxFrames
    }
}

export interface Settings {
    quick?: boolean
    term?: string
    lastCourseId?: string
    lastLectureId?: string
    lastOcrMsPerSlide?: number
    lastChunkMs?: number
    lastFinalMs?: number
    lastChunkCount?: number
    video?: VideoSettings
}

export interface StoredVideoOcr {
    version: number
    url: string
    mode: string
    texts: Record<string, string>
}

export interface StoredNote {
    markdown: string
    updatedAt: string
    fingerprint?: string
    source?: 'ppt' | 'transcript' | 'mixed'
    title?: string
}

export interface StoredOcr {
    version: number
    texts: Record<string, string>
}

export const OCR_VERSION = 6
export const OCR_CACHE_LIMIT = 20
export const VIDEO_CACHE_LIMIT = 20

const SETTINGS_KEY = 'settings'
const NOTE_PREFIX = 'note:'
const OCR_PREFIX = 'ocr:'
const OCR_INDEX_KEY = 'ocrIndex'
const VIDEO_PREFIX = 'video:'
const VIDEO_INDEX_KEY = 'videoIndex'

export function noteKey(courseId: string, lectureId: string, quick = false): string {
    return `${NOTE_PREFIX}${courseId}:${lectureId}${quick ? ':quick' : ''}`
}

export function ocrKey(courseId: string, lectureId: string): string {
    return `${OCR_PREFIX}${courseId}:${lectureId}`
}

export function videoKey(courseId: string, lectureId: string): string {
    return `${VIDEO_PREFIX}${courseId}:${lectureId}`
}

export async function loadSettings(client: PluginClient): Promise<Settings> {
    return (await client.storage.get<Settings>(SETTINGS_KEY)) ?? {}
}

export async function saveSettings(client: PluginClient, settings: Settings): Promise<void> {
    await client.storage.set(SETTINGS_KEY, settings)
}

export async function loadNote(client: PluginClient, courseId: string, lectureId: string, quick = false): Promise<StoredNote | null> {
    return client.storage.get<StoredNote>(noteKey(courseId, lectureId, quick))
}

export async function saveNote(client: PluginClient, courseId: string, lectureId: string, note: StoredNote, quick = false): Promise<void> {
    await client.storage.set(noteKey(courseId, lectureId, quick), note)
}

export async function deleteNote(client: PluginClient, courseId: string, lectureId: string, quick = false): Promise<void> {
    await client.storage.delete(noteKey(courseId, lectureId, quick))
}

export async function loadOcr(client: PluginClient, courseId: string, lectureId: string): Promise<Record<string, string> | null> {
    const stored = await client.storage.get<StoredOcr>(ocrKey(courseId, lectureId))
    if (!stored || stored.version !== OCR_VERSION || !stored.texts || typeof stored.texts !== 'object') return null
    return stored.texts
}

export async function loadVideoOcr(client: PluginClient, courseId: string, lectureId: string, url: string, mode: string): Promise<Record<string, string> | null> {
    const stored = await client.storage.get<StoredVideoOcr>(videoKey(courseId, lectureId))
    if (!stored || stored.version !== OCR_VERSION || stored.url !== url || stored.mode !== mode || !stored.texts || typeof stored.texts !== 'object') return null
    return stored.texts
}

export async function saveVideoOcr(client: PluginClient, courseId: string, lectureId: string, url: string, mode: string, texts: Record<string, string>): Promise<void> {
    const key = videoKey(courseId, lectureId)
    await client.storage.set(key, {version: OCR_VERSION, url, mode, texts} satisfies StoredVideoOcr)
    const index = (await client.storage.get<string[]>(VIDEO_INDEX_KEY)) ?? []
    const next = [key, ...index.filter(item => item !== key)]
    for (const stale of next.slice(VIDEO_CACHE_LIMIT)) await client.storage.delete(stale)
    await client.storage.set(VIDEO_INDEX_KEY, next.slice(0, VIDEO_CACHE_LIMIT))
}

export async function saveOcr(client: PluginClient, courseId: string, lectureId: string, texts: Record<string, string>): Promise<void> {
    const key = ocrKey(courseId, lectureId)
    await client.storage.set(key, {version: OCR_VERSION, texts})
    const index = (await client.storage.get<string[]>(OCR_INDEX_KEY)) ?? []
    const next = [key, ...index.filter(item => item !== key)]
    for (const stale of next.slice(OCR_CACHE_LIMIT)) await client.storage.delete(stale)
    await client.storage.set(OCR_INDEX_KEY, next.slice(0, OCR_CACHE_LIMIT))
}