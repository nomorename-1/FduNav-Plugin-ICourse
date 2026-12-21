import type {PluginLlmMessage} from '@fdunav/sdk'
import {chunkSegments} from './chunk'
import type {MaterialSegment} from './material'
import {detectNoteLanguage, enrichMessages, mapMessages, mergeMessages, quickCompressMessages, reduceMessages} from './prompts'
import {QUICK_TEXT_LIMIT, QUICK_TEXT_LIMIT_EN, readableLength} from './quick'
import type {CourseClassification} from './classify'

export interface LlmLike {
    stream(input: {requestId: string; messages: PluginLlmMessage[]}, onDelta: (text: string) => void): Promise<string>
    cancel(requestId: string): Promise<boolean>
}

export type NotePhase = 'map' | 'merge' | 'final' | 'enrich'

export interface GenerateCallbacks {
    onProgress?(info: {phase: NotePhase; index: number; count: number}): void
    onPartial?(text: string): void
    onOutline?(index: number, outline: string): void
    signal?: AbortSignal
}

export const REDUCE_INPUT_LIMIT = 20000
export const MAP_CONCURRENCY = 2
export const ENRICH_NOTE_LIMIT = 20000

let counter = 0

function nextRequestId(): string {
    return `icn-${Date.now().toString(36)}-${(++counter).toString(36)}`
}

function packParts(parts: string[], limit: number): string[] {
    const batches: string[] = []
    let current = ''
    for (const part of parts) {
        if (part.length > limit) {
            if (current) {
                batches.push(current)
                current = ''
            }
            for (let index = 0; index < part.length; index += limit) {
                batches.push(part.slice(index, index + limit))
            }
            continue
        }
        if (current && current.length + 2 + part.length > limit) {
            batches.push(current)
            current = ''
        }
        current = current ? `${current}\n\n${part}` : part
    }
    if (current) batches.push(current)
    return batches
}

async function callStream(
    llm: LlmLike, messages: PluginLlmMessage[], callbacks: GenerateCallbacks
): Promise<string> {
    const requestId = nextRequestId()
    const onAbort = () => {
        void llm.cancel(requestId).catch(() => undefined)
    }
    callbacks.signal?.addEventListener('abort', onAbort, {once: true})
    try {
        let streaming = ''
        const result = await llm.stream({requestId, messages}, delta => {
            streaming += delta
            callbacks.onPartial?.(streaming)
        })
        const finalText = (result ?? streaming).trim()
        if (!finalText) throw new Error('模型没有返回内容')
        return finalText
    } finally {
        callbacks.signal?.removeEventListener('abort', onAbort)
    }
}

export async function generateNotes(
    title: string, segments: MaterialSegment[], llm: LlmLike, callbacks: GenerateCallbacks = {},
    classification?: CourseClassification, quick = false, sections?: Record<string, string[]>
): Promise<string> {
    const chunks = chunkSegments(segments)
    if (!chunks.length) throw new Error('没有可用于生成笔记的素材')
    const lang = detectNoteLanguage(segments)
    const chosen = lang === 'en' ? sections?.en : sections?.[classification?.family ?? '通用']

    const outlines: string[] = new Array(chunks.length).fill('')
    let nextChunk = 0
    let completedChunks = 0
    const mapWorker = async () => {
        while (true) {
            const index = nextChunk++
            if (index >= chunks.length) return
            callbacks.signal?.throwIfAborted()
            outlines[index] = await callStream(llm, mapMessages(index + 1, chunks.length, chunks[index], title, lang, classification, quick), callbacks)
            completedChunks++
            callbacks.onProgress?.({phase: 'map', index: completedChunks, count: chunks.length})
        }
    }
    await Promise.all(Array.from({length: Math.min(MAP_CONCURRENCY, chunks.length)}, () => mapWorker()))
    for (let index = 0; index < outlines.length; index++) callbacks.onOutline?.(index + 1, outlines[index])

    let parts = outlines
    let guard = 0
    while (parts.length > 1 && parts.reduce((sum, part) => sum + part.length, 0) > REDUCE_INPUT_LIMIT && guard++ < 8) {
        const batches = packParts(parts, REDUCE_INPUT_LIMIT)
        if (batches.length >= parts.length) break
        const merged: string[] = []
        for (let index = 0; index < batches.length; index++) {
            callbacks.signal?.throwIfAborted()
            callbacks.onProgress?.({phase: 'merge', index: index + 1, count: batches.length})
            merged.push(await callStream(llm, mergeMessages(title, batches[index], lang, classification), callbacks))
        }
        parts = merged
    }

    callbacks.onProgress?.({phase: 'final', index: 1, count: 1})
    let markdown = await callStream(llm, reduceMessages(title, parts.join('\n\n'), lang, classification, quick, chosen), callbacks)
    if (quick && readableLength(markdown) > (lang === 'en' ? QUICK_TEXT_LIMIT_EN : QUICK_TEXT_LIMIT)) {
        const compressed = await callStream(llm, quickCompressMessages(title, markdown, lang), callbacks)
        if (compressed.trim()) markdown = compressed.trim()
    }
    if (!quick && markdown.length <= ENRICH_NOTE_LIMIT) {
        callbacks.signal?.throwIfAborted()
        callbacks.onProgress?.({phase: 'enrich', index: 1, count: 1})
        try {
            const enriched = await callStream(llm, enrichMessages(title, markdown, lang, classification), callbacks)
            callbacks.signal?.throwIfAborted()
            if (enriched) markdown = enriched
        } catch (error) {
            if (callbacks.signal?.aborted) throw error
        }
    }
    return markdown
}