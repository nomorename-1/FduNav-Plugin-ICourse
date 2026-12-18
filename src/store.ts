import type {PluginClient} from '@fdunav/sdk'

export interface Settings {
    term?: string
    lastCourseId?: string
    lastLectureId?: string
}

export interface StoredNote {
    markdown: string
    updatedAt: string
    fingerprint?: string
    source?: 'ppt' | 'transcript' | 'mixed'
    title?: string
}

const SETTINGS_KEY = 'settings'
const NOTE_PREFIX = 'note:'

export function noteKey(courseId: string, lectureId: string): string {
    return `${NOTE_PREFIX}${courseId}:${lectureId}`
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
