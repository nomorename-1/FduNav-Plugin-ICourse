import type {PluginClient, PluginLlmMessage} from '@fdunav/sdk'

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

export async function readFrameWithVision(client: PluginClient, imageDataUrl: string, context: string, signal?: AbortSignal): Promise<string> {
    const requestId = nextVisionRequestId()
    const onAbort = () => {
        void client.llm.cancel(requestId).catch(() => undefined)
    }
    signal?.addEventListener('abort', onAbort, {once: true})
    try {
        const result = await client.llm.complete({requestId, messages: buildVisionMessages(imageDataUrl, context)})
        return (result ?? '').trim()
    } finally {
        signal?.removeEventListener('abort', onAbort)
    }
}
