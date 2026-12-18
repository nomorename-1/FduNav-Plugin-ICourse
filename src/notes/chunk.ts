import type {MaterialSegment} from './material'

export const CHUNK_LIMIT = 12000

export function formatSegment(segment: MaterialSegment): string {
    return segment.at ? `[${segment.at}] ${segment.text}` : segment.text
}

export function chunkSegments(segments: MaterialSegment[], limit = CHUNK_LIMIT): string[] {
    const chunks: string[] = []
    let current = ''
    const flush = () => {
        if (current.trim()) chunks.push(current.trim())
        current = ''
    }
    for (const segment of segments) {
        const line = formatSegment(segment)
        if (line.length > limit) {
            flush()
            for (let index = 0; index < line.length; index += limit) {
                chunks.push(line.slice(index, index + limit))
            }
            continue
        }
        if (current && current.length + 1 + line.length > limit) flush()
        current = current ? `${current}\n${line}` : line
    }
    flush()
    return chunks
}
