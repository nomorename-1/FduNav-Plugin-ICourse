import type {PluginLlmMessage} from '@fdunav/sdk'

const MAP_SYSTEM = '你是一名擅长帮大学生整理课堂笔记的助教。你会拿到同一讲次、按时间排列的两路素材：带【课件第 N 页】标记的课件文字（由 PPT 截图 OCR 得到，可能有识别错误），以及带 [mm:ss] 时间戳的课堂语音转写（口语、可能有错字）。只依据素材整理，不编造；素材里没有的内容写「素材未提及」。'

const REDUCE_SYSTEM = '你是一名擅长帮大学生整理课堂笔记的助教。请把同一讲次各段的提纲整合成一份学生可以直接抄进笔记本、拿来复习的课堂笔记（Markdown）。只依据素材，不编造；公式用 LaTeX（$...$）；每条关键内容保留来源标注（课件第 N 页 / mm:ss）。'

export function mapMessages(part: number, total: number, chunk: string, title: string): PluginLlmMessage[] {
    return [
        {role: 'system', content: MAP_SYSTEM},
        {
            role: 'user',
            content: `课程讲次：${title}\n这是第 ${part}/${total} 段素材。请整理这一段的提纲（Markdown 列表）：\n1. 先看【课件第 N 页】的文字，列出关键概念、定义、定理/结论、公式与符号约定、推导步骤、例题步骤、易错点；\n2. 再用同一时段的语音转写补充课件没讲清的推理、例子与强调点；\n3. 每条结尾标注来源（课件第 N 页 / mm:ss），不要复述寒暄、点名、设备调试等无关内容；\n4. 数学公式用 LaTeX（$...$）书写；OCR 或转写明显误识别的地方可依据上下文改正，拿不准的写「疑似」。\n控制在 1200 字以内。\n\n---\n${chunk}`
        }
    ]
}

export function mergeMessages(title: string, outline: string): PluginLlmMessage[] {
    return [
        {role: 'system', content: '你是严谨的课堂笔记整理助手。只依据给定素材，不合并不存在的结论。把多段提纲合并压缩，去重，保留公式与推导步骤、来源标注与主题结构。输出 Markdown。'},
        {
            role: 'user',
            content: `课程讲次：${title}\n下面是按时间顺序的多段提纲，请合并压缩为更短的提纲（不超过原来的七成），保留每段的结论、公式、推导步骤与来源标注。\n\n---\n${outline}`
        }
    ]
}

export function reduceMessages(title: string, outline: string): PluginLlmMessage[] {
    return [
        {role: 'system', content: REDUCE_SYSTEM},
        {
            role: 'user',
            content: `课程讲次：${title}\n下面是同一讲次按时间顺序的各段提纲。请整合为完整课堂笔记，按这些小节组织（没有内容的可省略）：\n## 本节速览\n## 关键概念与定义\n## 定理与公式（含推导过程）\n## 例题与解题步骤\n## 易错点与考点\n## 时间轴要点\n要求：面向复习，写学生真正会记在笔记本上的关键语句；定理写出条件与结论，公式写清符号，推导给出步骤与依据；优先保证概念、定理公式、推导与例题，把篇幅用在真正的内容上；保留来源标注（课件第 N 页 / mm:ss）。自测题是低优先级可选项：只有在素材内容适合时才在文末附 2–3 道简短自测题（可省略，不要为凑题而占用篇幅）。\n\n---\n${outline}`
        }
    ]
}
