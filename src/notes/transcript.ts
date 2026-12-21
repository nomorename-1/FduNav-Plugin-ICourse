import type {PluginLlmMessage} from '@fdunav/sdk'
import type {TranscriptSegment} from '../api/types'
import type {CourseClassification} from './classify'
import {detectNoteLanguage, transcriptAbnormalMessages, transcriptRepairMessages} from './prompts'

export const VISUAL_SAMPLE_LIMIT = 6000
export const TRANSCRIPT_JUDGE_SAMPLE_LIMIT = 6000
export const TRANSCRIPT_CHUNK_LIMIT = 4000

export interface RepairLlm {
    complete(input: {requestId: string; messages: PluginLlmMessage[]}): Promise<string>
}

export interface TranscriptRepairResult {
    segments: TranscriptSegment[]
    repaired: boolean
    failed: boolean
}

let counter = 0

function nextRequestId(prefix: string): string {
    return `${prefix}-${Date.now().toString(36)}-${(++counter).toString(36)}`
}

function isAbortError(error: unknown): boolean {
    return (error as {name?: string} | null)?.name === 'AbortError'
}

function rethrowIfAborted(error: unknown, signal?: AbortSignal): void {
    if (signal?.aborted) {
        if (isAbortError(error)) throw error
        signal.throwIfAborted()
    }
    if (isAbortError(error)) throw error
}

export function transcriptSample(transcript: TranscriptSegment[], limit = TRANSCRIPT_JUDGE_SAMPLE_LIMIT): string {
    return transcript.map(segment => segment.text).join('\n').slice(0, limit)
}

export async function judgeTranscriptAbnormal(
    llm: RepairLlm,
    transcript: TranscriptSegment[],
    title: string,
    classification?: CourseClassification,
    signal?: AbortSignal
): Promise<boolean> {
    if (!transcript.length) return false
    signal?.throwIfAborted()
    try {
        const answer = await llm.complete({
            requestId: nextRequestId('icr-judge'),
            messages: transcriptAbnormalMessages(title, transcriptSample(transcript), classification)
        })
        signal?.throwIfAborted()
        return (answer ?? '').trim().startsWith('是')
    } catch (error) {
        rethrowIfAborted(error, signal)
        return false
    }
}

export function splitTranscriptChunks(segments: TranscriptSegment[], limit = TRANSCRIPT_CHUNK_LIMIT): TranscriptSegment[][] {
    const chunks: TranscriptSegment[][] = []
    let current: TranscriptSegment[] = []
    let size = 0
    const flush = () => {
        if (current.length) chunks.push(current)
        current = []
        size = 0
    }
    for (const segment of segments) {
        const length = segment.text.length
        if (length > limit) {
            flush()
            for (let index = 0; index < length; index += limit) {
                chunks.push([{...segment, text: segment.text.slice(index, index + limit)}])
            }
            continue
        }
        if (current.length && size + 1 + length > limit) flush()
        if (current.length) size += 1 + length
        else size = length
        current.push(segment)
    }
    flush()
    return chunks
}

export async function repairTranscript(
    llm: RepairLlm,
    transcript: TranscriptSegment[],
    visualTexts: string[],
    title: string,
    classification?: CourseClassification,
    signal?: AbortSignal
): Promise<TranscriptSegment[] | null> {
    const chunks = splitTranscriptChunks(transcript)
    if (!chunks.length) return null
    const visualTextSample = visualTexts.join('\n').slice(0, VISUAL_SAMPLE_LIMIT)
    const lang = detectNoteLanguage(transcript)
    const repaired: TranscriptSegment[] = []
    let succeeded = 0
    for (const chunk of chunks) {
        signal?.throwIfAborted()
        const chunkText = chunk.map(segment => segment.text).join('\n')
        let text = ''
        try {
            const answer = await llm.complete({
                requestId: nextRequestId('icr-repair'),
                messages: transcriptRepairMessages(title, chunkText, visualTextSample, classification, lang)
            })
            signal?.throwIfAborted()
            text = (answer ?? '').trim()
        } catch (error) {
            rethrowIfAborted(error, signal)
            text = ''
        }
        if (text) succeeded++
        repaired.push({
            start: chunk[0].start,
            end: chunk[chunk.length - 1].end,
            text: text || chunkText
        })
    }
    return succeeded > 0 ? repaired : null
}

export async function repairTranscriptIfAbnormal(
    llm: RepairLlm,
    transcript: TranscriptSegment[],
    visualTexts: string[],
    title: string,
    classification?: CourseClassification,
    signal?: AbortSignal
): Promise<TranscriptRepairResult> {
    if (!transcript.length) return {segments: transcript, repaired: false, failed: false}
    if (!(await judgeTranscriptAbnormal(llm, transcript, title, classification, signal))) {
        return {segments: transcript, repaired: false, failed: false}
    }
    const repaired = await repairTranscript(llm, transcript, visualTexts, title, classification, signal)
    if (repaired) return {segments: repaired, repaired: true, failed: false}
    return {segments: transcript, repaired: false, failed: true}
}
