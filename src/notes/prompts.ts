import type {PluginLlmMessage} from '@fdunav/sdk'

export function mapMessages(part: number, total: number, chunk: string, title: string): PluginLlmMessage[] {
    return [
        {
            role: 'system',
            content: '你是严谨的课堂笔记整理助手。只依据给定素材，不编造；素材缺失或不清楚的地方标注「素材未提及」。输出 Markdown，保留素材里的时间或页码。'
        },
        {
            role: 'user',
            content: `课程讲次：${title}\n这是第 ${part}/${total} 段课堂素材。请提炼这一段的提纲要点：按主题分点，每条给出对应时间戳或页码（素材中有的话）；保留定义、公式、例题与结论。控制在 1500 字以内。\n\n---\n${chunk}`
        }
    ]
}

export function mergeMessages(title: string, outline: string): PluginLlmMessage[] {
    return [
        {
            role: 'system',
            content: '你是严谨的课堂笔记整理助手。只依据给定素材，不编造。把多段提纲合并压缩，去重，保留主题结构、时间戳与页码。输出 Markdown。'
        },
        {
            role: 'user',
            content: `课程讲次：${title}\n下面是按时间顺序的多段提纲，请合并压缩为更短的提纲（不超过原来的七成），保留每段的关键结论与时间戳。\n\n---\n${outline}`
        }
    ]
}

export function reduceMessages(title: string, outline: string): PluginLlmMessage[] {
    return [
        {
            role: 'system',
            content: '你是严谨的课堂笔记整理助手。只依据给定素材，不编造；把分段提纲整合成一份完整、可复习的课堂笔记，输出 Markdown。'
        },
        {
            role: 'user',
            content: `课程讲次：${title}\n下面是同一讲次按时间顺序的各段提纲。请整合为完整课堂笔记，包含这些小节（没有内容的可省略）：\n## 本节概览\n## 核心知识点\n## 定义与公式\n## 例题与推导\n## 易错点\n## 自测问题\n## 时间轴要点\n为关键内容保留时间戳或页码。\n\n---\n${outline}`
        }
    ]
}
