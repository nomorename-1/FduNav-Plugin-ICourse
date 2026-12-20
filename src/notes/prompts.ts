import type {PluginLlmMessage} from '@fdunav/sdk'
import type {CourseClassification, CourseFamily} from './classify'

export type NoteLanguage = 'zh' | 'en'

function stripMath(text: string): string {
    return text
        .replace(/\$\$[\s\S]*?\$\$/g, ' ')
        .replace(/\$[^$\n]*\$/g, ' ')
        .replace(/\\\([\s\S]*?\\\)/g, ' ')
        .replace(/\\\[[\s\S]*?\\\]/g, ' ')
        .replace(/\\[a-zA-Z]+/g, ' ')
}

export function detectNoteLanguage(segments: {text: string}[]): NoteLanguage {
    let latin = 0
    let cjk = 0
    for (const segment of segments) {
        for (const ch of stripMath(segment.text)) {
            const code = ch.codePointAt(0) ?? 0
            if (code >= 0x4e00 && code <= 0x9fff) cjk++
            else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) latin++
        }
    }
    return latin > 0 && latin >= (latin + cjk) * 0.5 ? 'en' : 'zh'
}

interface ZhStrategy {
    map: string[]
    sections: string[]
    rule: string
}

const ZH_STRATEGIES: Record<CourseFamily, ZhStrategy> = {
    '文': {
        map: [
            '先看【课件第 N 页】或【视频帧 mm:ss】的文字，列出核心概念与观点、关键人物/文献/事件、论证逻辑与框架、案例与材料分析、易混概念辨析与可能的考点；文科课程不要套用定理/公式/例题的理科结构，除非素材里确实出现；',
            '再用同一时段的语音转写补充老师对观点的解释、举例与强调点（如论述角度、答题思路）；'
        ],
        sections: ['本节速览', '核心概念与观点', '论证脉络与逻辑框架', '关键人物·文献·事件', '案例与材料分析', '易混概念辨析', '考点与答题要点', '时间轴要点'],
        rule: '文科课程：把篇幅用在观点、概念、论证与材料上；不要虚构公式、推导或计算例题。'
    },
    '理': {
        map: [
            '先看【课件第 N 页】或【视频帧 mm:ss】的文字，列出关键概念、定义、定理/结论、公式与符号约定、推导步骤、例题步骤、易错点；',
            '再用同一时段的语音转写补充课件没讲清的推理、例子与强调点；'
        ],
        sections: ['本节速览', '关键概念与定义', '定理与公式（含推导过程）', '例题与解题步骤', '易错点与考点', '时间轴要点'],
        rule: '理科课程：定理写出条件与结论，公式写清符号，推导给出步骤与依据。'
    },
    '工': {
        map: [
            '先看【课件第 N 页】或【视频帧 mm:ss】的文字，列出关键概念与术语、原理/定理与公式（条件、推导）、方法·流程·设计步骤、计算与设计例题、工程应用实例、易错点；',
            '再用同一时段的语音转写补充思路、例子与强调点；'
        ],
        sections: ['本节速览', '核心概念与术语', '原理·定理与公式（含推导）', '方法·流程·设计步骤', '计算与设计例题', '工程应用与实例', '易错点与考点', '时间轴要点'],
        rule: '工科课程：强调原理与条件、方法与步骤、计算/设计例题和工程应用，公式用 LaTeX。'
    },
    '医': {
        map: [
            '先看【课件第 N 页】或【视频帧 mm:ss】的文字，列出核心名词与定义、结构与功能、机制/通路、诊断与鉴别、临床表现与处理、记忆要点、易混点；',
            '再用同一时段的语音转写补充讲解、例子与强调点；'
        ],
        sections: ['本节速览', '核心名词与定义', '结构与功能（机制）', '诊断与鉴别', '临床表现与处理', '记忆要点', '易混点与考点', '时间轴要点'],
        rule: '医科课程：名词定义、结构功能、机制通路、诊断鉴别、治疗处理、易混点与考点。'
    },
    '通识': {
        map: [
            '先看【课件第 N 页】或【视频帧 mm:ss】的文字，列出核心概念与要点、重要史实/人物/事件、规则与方法、案例与实务、易错点与考核要点；通识/公共基础课不要套用专业课的定理推导或例题结构；',
            '再用同一时段的语音转写补充老师的讲解、例子与强调点；'
        ],
        sections: ['本节速览', '核心概念与要点', '重要史实·人物·事件', '规则·方法·实务', '案例与分析', '易错点与考核要点', '时间轴要点'],
        rule: '通识/公共基础课程：按课程本身的方式整理（概念、要点、规则/方法、案例），不要套用专业课的公式推导或例题结构。'
    },
    '通用': {
        map: [
            '先看【课件第 N 页】或【视频帧 mm:ss】的文字，列出关键概念、要点、例子与值得记的地方；',
            '再用语音转写补充解释、例子与强调点；'
        ],
        sections: ['本节速览', '关键概念与定义', '主要内容与要点', '例题/案例与步骤', '易错点与考点', '时间轴要点'],
        rule: '未判定学科：按素材自身形态组织，不要硬套公式或例题。'
    }
}

const POLITICS_RULE = '思政课程：按「观点—依据—意义」整理，注意区分易混表述，标注辨析题/材料分析题/论述题可能的考法。'

const MAP_SYSTEM = '你是一名擅长帮大学生整理课堂笔记的助教。你会拿到同一讲次、按时间排列的两路素材：带【课件第 N 页】或【视频帧 mm:ss】标记的视觉素材文字（由 PPT 截图或视频关键帧 OCR 得到，可能有识别错误），以及带 [mm:ss] 时间戳的课堂语音转写（口语、可能有错字）。只依据素材整理，不编造；素材里没有的内容写「素材未提及」。'

const EN_MAP_SYSTEM = 'You are a teaching assistant who writes university lecture notes. The material is from an English-language course: slide text marked 【课件第 N 页】 (OCR of PPT screenshots, may contain OCR errors) and a [mm:ss]-timestamped lecture transcript (spoken English, may contain typos). Write mainly in English, keep the original English terms, definitions and quotations; Chinese is only for short glosses (e.g. 中文释义). Only use the given material; write 「素材未提及」 when something is absent.'

const REDUCE_SYSTEM = '你是一名擅长帮大学生整理课堂笔记的助教。请把同一讲次各段的提纲整合成一份学生可以直接抄进笔记本、拿来复习的课堂笔记（Markdown）。只依据素材，不编造；公式用 LaTeX（$...$）；每条关键内容保留来源标注（课件第 N 页 / mm:ss）。'

const EN_REDUCE_SYSTEM = 'You are a teaching assistant who writes university lecture notes. Merge the outlines of one English-language lecture into a complete, revision-ready Markdown note. Write MAINLY IN ENGLISH — keep the original English terms, definitions, quotations and examples; Chinese is only for short glosses (e.g. 中文释义). Use LaTeX ($...$) for formulas; keep the source labels (课件第 N 页 / mm:ss); do not invent facts.'

function classificationLabel(classification?: CourseClassification): string {
    if (!classification) return '未判定'
    return `${classification.family}类${classification.college ? `（${classification.college}）` : ''}`
}

function strategyOf(classification?: CourseClassification): {strategy: ZhStrategy; extra: string} {
    const family: CourseFamily = classification?.family ?? '通用'
    const strategy = ZH_STRATEGIES[family]
    const extra = classification?.politics && family === '文' ? POLITICS_RULE : ''
    return {strategy, extra}
}

export function mapMessages(part: number, total: number, chunk: string, title: string, lang: NoteLanguage = 'zh', classification?: CourseClassification, quick = false): PluginLlmMessage[] {
    if (quick && lang === 'en') {
        return [
            {role: 'system', content: EN_MAP_SYSTEM},
            {
                role: 'user',
                content: `Lecture: ${title}\nThis is part ${part}/${total} of the material (English-language course, QUICK KEY-POINTS mode). List at most 2-4 key points for this part, one short sentence each; no details; use LaTeX for formulas; mark uncertain items 疑似; skip greetings and logistics; within 150 words.\n\n---\n${chunk}`
            }
        ]
    }
    if (quick) {
        return [
            {role: 'system', content: MAP_SYSTEM},
            {
                role: 'user',
                content: `课程讲次：${title}\n这是第 ${part}/${total} 段素材（快速要点模式）。请只列本段最关键的 2–4 条要点，每条一句话，不要展开细节；公式用 LaTeX；看不清写「疑似」；不要寒暄与设备调试内容；全文不超过 120 字。\n\n---\n${chunk}`
            }
        ]
    }
    if (lang === 'en') {
        return [
            {role: 'system', content: EN_MAP_SYSTEM},
            {
                role: 'user',
                content: `Lecture: ${title}\nThis is part ${part}/${total} of the material (an English-language course). Write an outline (Markdown list) for this part:\n1. Mainly in English: keep the original English terms, definitions, examples and quotations; Chinese only as short glosses.\n2. Focus on: new words & phrases (word + 中文释义 + example sentence), new concepts, reading/writing/speaking skills and techniques, text structure and key points.\n3. Use LaTeX ($...$) for any formulas.\n4. End each point with its source label (课件第 N 页 / mm:ss); skip greetings and logistics.\n5. Correct obvious OCR/ASR misrecognitions from context; mark uncertain ones as 疑似.\nKeep it within 1200 characters.\n\n---\n${chunk}`
            }
        ]
    }
    const {strategy, extra} = strategyOf(classification)
    const items = [
        ...strategy.map,
        '每条结尾标注来源（课件第 N 页 / mm:ss），不要复述寒暄、点名、设备调试等无关内容；',
        '公式用 LaTeX（$...$）书写（仅素材里确实出现公式时）；OCR 或转写明显误识别的地方可依据上下文改正，拿不准的写「疑似」。',
        '控制在 1200 字以内。'
    ]
    return [
        {role: 'system', content: MAP_SYSTEM},
        {
            role: 'user',
            content: `课程讲次：${title}\n课程分类：${classificationLabel(classification)}${extra ? `\n分类提示：${extra}` : ''}\n这是第 ${part}/${total} 段素材。请整理这一段的提纲（Markdown 列表）：\n${items.map((line, index) => `${index + 1}. ${line}`).join('\n')}\n\n---\n${chunk}`
        }
    ]
}

export function mergeMessages(title: string, outline: string, lang: NoteLanguage = 'zh', classification?: CourseClassification): PluginLlmMessage[] {
    if (lang === 'en') {
        return [
            {role: 'system', content: 'You are careful lecture-note assistant. Only use the given material. Merge and compress the outlines: deduplicate, keep the English terms, definitions, examples, skills, formulas and source labels. Output Markdown.'},
            {
                role: 'user',
                content: `Lecture: ${title}\nBelow are the outlines of this lecture in time order. Merge and compress them into a shorter outline (at most 70% of the original), mainly in English, keeping key conclusions, formulas, derivations and source labels.\n\n---\n${outline}`
            }
        ]
    }
    return [
        {role: 'system', content: '你是严谨的课堂笔记整理助手。只依据给定素材，不合并不存在的结论。把多段提纲合并压缩，去重，保留公式与推导步骤、来源标注与主题结构。输出 Markdown。'},
        {
            role: 'user',
            content: `课程讲次：${title}\n课程分类：${classificationLabel(classification)}\n下面是按时间顺序的多段提纲，请合并压缩为更短的提纲（不超过原来的七成），保留每段的结论、论点、公式、推导步骤与来源标注。\n\n---\n${outline}`
        }
    ]
}

export function reduceMessages(title: string, outline: string, lang: NoteLanguage = 'zh', classification?: CourseClassification, quick = false): PluginLlmMessage[] {
    if (quick && lang === 'en') {
        return [
            {role: 'system', content: EN_REDUCE_SYSTEM},
            {
                role: 'user',
                content: `Lecture: ${title}\nQUICK KEY-POINTS mode. Compress the outlines below into a bullet list (Markdown), at most 6-10 bullets, one short sentence each. Total readable text must be at most 2000 characters; aim for 1500-2000 characters when the material allows, keeping key formulas and examples. No long paragraphs, no source labels, no timeline, no self-test questions. Use LaTeX ($...$) for formulas. Write in English.\n\n---\n${outline}`
            }
        ]
    }
    if (quick) {
        return [
            {role: 'system', content: REDUCE_SYSTEM},
            {
                role: 'user',
                content: `课程讲次：${title}\n下面是按时间顺序的各段提纲（快速要点模式）。请输出一份**要点清单**（Markdown，最多 2 个小节）：\n- 只保留最重要的要点（4–8 条），每条一句话；\n- 可读文字总数 ≤ 800 字，尽量写满 600–800 字（素材够多时），保留关键公式与例子；\n- 不要写长段落、不要来源标注、不要时间轴、不要自测题；\n- 公式用 LaTeX（$...$）。\n\n---\n${outline}`
            }
        ]
    }
    if (lang === 'en') {
        return [
            {role: 'system', content: EN_REDUCE_SYSTEM},
            {
                role: 'user',
                content: `Lecture: ${title}\nBelow are the outlines of this lecture in time order. Merge them into a complete lecture note, mainly in English, organized under these sections (omit empty ones):\n## Overview\n## Key Concepts & Definitions\n## New Words & Phrases (word — 中文释义 — example sentence)\n## Skills & Techniques (reading / writing / speaking / study skills)\n## Examples & Analysis\n## Common Pitfalls & Exam Points\n## Timeline\nRequirements: write what a student would really put in a notebook; keep the English wording, definitions and quotations; Chinese only as short glosses; keep the source labels (课件第 N 页 / mm:ss); use LaTeX ($...$) for formulas. Self-test questions are a LOW-PRIORITY optional extra: only add 2–3 short questions at the end when the material suits it (may be omitted; do not pad).\n\n---\n${outline}`
            }
        ]
    }
    const {strategy, extra} = strategyOf(classification)
    return [
        {role: 'system', content: REDUCE_SYSTEM},
        {
            role: 'user',
            content: `课程讲次：${title}\n课程分类：${classificationLabel(classification)}${extra ? `\n分类提示：${extra}` : ''}\n下面是同一讲次按时间顺序的各段提纲。请整合为完整课堂笔记，按这些小节组织（没有内容的可省略）：\n${strategy.sections.map(section => `## ${section}`).join('\n')}\n要求：面向复习，写学生真正会记在笔记本上的关键语句；${strategy.rule}${extra} 保留来源标注（课件第 N 页 / mm:ss）。自测题是低优先级可选项：只有在素材内容适合时才在文末附 2–3 道简短自测题（可省略，不要为凑题而占用篇幅）。\n\n---\n${outline}`
        }
    ]
}

export function quickCompressMessages(title: string, note: string, lang: NoteLanguage = 'zh'): PluginLlmMessage[] {
    const instruction = lang === 'en'
        ? `The note below exceeds 2000 readable characters. Compress it into a bullet list of at most 12 bullets within 2000 readable characters. Keep only the key points and formulas; drop source labels, timeline and self-test questions. Keep Markdown and LaTeX.`
        : `下面这份笔记超过了 800 字（可读文字）。请把它压缩成 800 字以内的要点清单：只保留要点与关键公式，去掉来源标注、时间轴与自测题；保持 Markdown 与 LaTeX。`
    return [
        {role: 'system', content: lang === 'en' ? EN_REDUCE_SYSTEM : REDUCE_SYSTEM},
        {role: 'user', content: `${lang === 'en' ? 'Lecture: ' : '课程讲次：'}${title}\n${instruction}\n\n---\n${note}`}
    ]
}
