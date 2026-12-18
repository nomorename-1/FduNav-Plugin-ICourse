import type {PluginClient} from '@fdunav/sdk'

export interface Settings {
    term?: string
    lastCourseId?: string
    lastLectureId?: string
    lastOcrMsPerSlide?: number
    lastChunkMs?: number
    lastFinalMs?: number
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

export const OCR_VERSION = 3
export const OCR_CACHE_LIMIT = 20

const SETTINGS_KEY = 'settings'
const NOTE_PREFIX = 'note:'
const OCR_PREFIX = 'ocr:'
const OCR_INDEX_KEY = 'ocrIndex'

export function noteKey(courseId: string, lectureId: string): string {
    return `${NOTE_PREFIX}${courseId}:${lectureId}`
}

export function ocrKey(courseId: string, lectureId: string): string {
    return `${OCR_PREFIX}${courseId}:${lectureId}`
}

export async function loadSettings(client: PluginClient): Promise<Settings> {
    return (await client.storage.get<Settings>(SETTINGS_KEY)) ?? {}
}

export async function saveSettings(client: PluginClient, settings: Settings): Promise<void> {
    await client.storage.set(SETTINGS_KEY, settings)
}

export async function loadNote(client: PluginClient, courseId: string, lectureId: string): Promise<StoredNote | null> {
    return client.storage.get<StoredNote>(noteKey(courseId, lectureId))
}

export async function saveNote(client: PluginClient, courseId: string, lectureId: string, note: StoredNote): Promise<void> {
    await client.storage.set(noteKey(courseId, lectureId), note)
}

export async function deleteNote(client: PluginClient, courseId: string, lectureId: string): Promise<void> {
    await client.storage.delete(noteKey(courseId, lectureId))
}

export async function loadOcr(client: PluginClient, courseId: string, lectureId: string): Promise<Record<string, string> | null> {
    const stored = await client.storage.get<StoredOcr>(ocrKey(courseId, lectureId))
    if (!stored || stored.version !== OCR_VERSION || !stored.texts || typeof stored.texts !== 'object') return null
    return stored.texts
}

export async function saveOcr(client: PluginClient, courseId: string, lectureId: string, texts: Record<string, string>): Promise<void> {
    const key = ocrKey(courseId, lectureId)
    await client.storage.set(key, {version: OCR_VERSION, texts})
    const index = (await client.storage.get<string[]>(OCR_INDEX_KEY)) ?? []
    const next = [key, ...index.filter(item => item !== key)]
    for (const stale of next.slice(OCR_CACHE_LIMIT)) await client.storage.delete(stale)
    await client.storage.set(OCR_INDEX_KEY, next.slice(0, OCR_CACHE_LIMIT))
}
