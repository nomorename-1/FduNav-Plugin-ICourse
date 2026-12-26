import type {PluginLlmMessage} from '@fdunav/sdk'
import type {HostClient} from '../host'
import type {BoardRegion} from './video'

let counter = 0

const VISION_SYSTEM = '你是大学课堂笔记助手。下面是一张课堂画面（可能是投影的课件、黑板板书或教师画面）。只转写画面里可读的文字与公式：公式用 LaTeX，其它文字按原文；看不清的标「疑似」，不要编造；没有可读文字就只输出「无」。'

export function buildVisionMessages(imageDataUrl: string, context: string): PluginLlmMessage[] {
    return [
        {role: 'system', content: VISION_SYSTEM},
        {
            role: 'user',
            content: [
                {type: 'text', text: context},
                {type: 'image_url', image_url: {url: imageDataUrl}}
            ]
        }
    ]
}

export function nextVisionRequestId(): string {
    return `icv-${Date.now().toString(36)}-${(++counter).toString(36)}`
}

export async function readFrameWithVision(client: HostClient, imageDataUrl: string, context: string, signal?: AbortSignal): Promise<string> {
    const requestId = nextVisionRequestId()
    const onAbort = () => {
        void client.model.cancel(requestId).catch(() => undefined)
    }
    signal?.addEventListener('abort', onAbort, {once: true})
    try {
        const result = await client.model.complete({requestId, messages: buildVisionMessages(imageDataUrl, context)})
        return (result ?? '').trim()
    } finally {
        signal?.removeEventListener('abort', onAbort)
    }
}

const REGION_SYSTEM = '你是图像分析助手，只输出 JSON。'

const REGION_PROMPT = '这是课堂视频的一帧。请框出画面中黑板或投影（有教学内容的区域），用 0–1000 的相对坐标输出 JSON：{"x":左上x,"y":左上y,"w":宽,"h":高}。只输出 JSON。'

export function parseBoardRegion(text: string): BoardRegion | null {
    const match = text.match(/\{[^{}]*\}/)
    if (!match) return null
    let raw: Record<string, unknown>
    try {
        raw = JSON.parse(match[0]) as Record<string, unknown>
    } catch {
        return null
    }
    const number = (value: unknown): number => {
        if (typeof value === 'number') return value
        if (typeof value === 'string' && value.trim()) return Number(value)
        return Number.NaN
    }
    const x = number(raw.x ?? raw.left)
    const y = number(raw.y ?? raw.top)
    const w = number(raw.w ?? raw.width)
    const h = number(raw.h ?? raw.height)
    if (![x, y, w, h].every(Number.isFinite)) return null
    const left = Math.max(0, Math.min(1, x / 1000))
    const top = Math.max(0, Math.min(1, y / 1000))
    const right = Math.max(0, Math.min(1, (x + w) / 1000))
    const bottom = Math.max(0, Math.min(1, (y + h) / 1000))
    const width = right - left
    const height = bottom - top
    if (width < 0.2 || height < 0.15) return null
    return {x: left, y: top, width, height}
}

export async function detectBoardRegion(client: HostClient, frameDataUrl: string, signal?: AbortSignal): Promise<BoardRegion | null> {
    const requestId = nextVisionRequestId()
    const onAbort = () => {
        void client.model.cancel(requestId).catch(() => undefined)
    }
    signal?.addEventListener('abort', onAbort, {once: true})
    try {
        const text = await client.model.complete({
            requestId,
            messages: [
                {role: 'system', content: REGION_SYSTEM},
                {role: 'user', content: [
                    {type: 'text', text: REGION_PROMPT},
                    {type: 'image_url', image_url: {url: frameDataUrl}}
                ]}
            ]
        })
        return parseBoardRegion(text ?? '')
    } catch {
        return null
    } finally {
        signal?.removeEventListener('abort', onAbort)
    }
}
