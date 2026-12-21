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
            '先看【课件第 N 页】或【视频帧】的文字，列出核心概念与观点、关键人物/文献/事件、论证逻辑与框架、案例与材料分析、易混概念辨析与可能的考点；文科课程不要套用定理/公式/例题的理科结构，除非素材里确实出现；',
            '再用同一时段的语音转写补充老师对观点的解释、举例与强调点（如论述角度、答题思路）；'
        ],
        sections: ['本节速览', '核心概念与观点', '论证脉络与逻辑框架', '关键人物·文献·事件', '案例与材料分析', '易混概念辨析', '考点与答题要点', '时间轴要点'],
        rule: '文科课程：把篇幅用在观点、概念、论证与材料上；不要虚构公式、推导或计算例题。'
    },
    '理': {
        map: [
            '先看【课件第 N 页】或【视频帧】的 PPT/板书文字，以视觉素材为主干：先列术语与定义，再列定理/规律（条件、结论）与证明/推导步骤、公式与符号约定、例题步骤、易错点；',
            '再用同一时段语音转写仅补全视觉素材没有的口头证明细节、条件解释与例子（不要用文字稿替代视觉素材主干）；'
        ],
        sections: ['本节速览', '术语与定义', '定理·规律与证明（含推导）', '例题与解题步骤', '易错点与考点', '时间轴要点'],
        rule: '理科课程：以 PPT/板书（视觉素材）为主干，先写术语与定义，再按条件→结论→证明/推导写定理与规律（数学写定理与证明，物理化学生物写定律、规律与推导），文字稿仅作补充；公式用 LaTeX。'
    },
    '工': {
        map: [
            '先看【课件第 N 页】或【视频帧】的文字，列出关键概念与术语、原理/定理与公式（条件、推导）、方法·流程·设计步骤、计算与设计例题、工程应用实例、易错点；',
            '再用同一时段的语音转写补充思路、例子与强调点；'
        ],
        sections: ['本节速览', '核心概念与术语', '原理·定理与公式（含推导）', '方法·流程·设计步骤', '计算与设计例题', '工程应用与实例', '易错点与考点', '时间轴要点'],
        rule: '工科课程：强调原理与条件、方法与步骤、计算/设计例题和工程应用，公式用 LaTeX。'
    },
    '医': {
        map: [
            '先看【课件第 N 页】或【视频帧】的文字，列出核心名词与定义、结构与功能、机制/通路、诊断与鉴别、临床表现与处理、记忆要点、易混点；',
            '再用同一时段的语音转写补充讲解、例子与强调点；'
        ],
        sections: ['本节速览', '核心名词与定义', '结构与功能（机制）', '诊断与鉴别', '临床表现与处理', '记忆要点', '易混点与考点', '时间轴要点'],
        rule: '医科课程：名词定义、结构功能、机制通路、诊断鉴别、治疗处理、易混点与考点。'
    },
    '通识': {
        map: [
            '先看【课件第 N 页】或【视频帧】的文字，列出核心概念与要点、重要史实/人物/事件、规则与方法、案例与实务、易错点与考核要点；通识/公共基础课不要套用专业课的定理推导或例题结构；',
            '再用同一时段的语音转写补充老师的讲解、例子与强调点；'
        ],
        sections: ['本节速览', '核心概念与要点', '重要史实·人物·事件', '规则·方法·实务', '案例与分析', '易错点与考核要点', '时间轴要点'],
        rule: '通识/公共基础课程：按课程本身的方式整理（概念、要点、规则/方法、案例），不要套用专业课的公式推导或例题结构。'
    },
    '通用': {
        map: [
            '先看【课件第 N 页】或【视频帧】的文字，列出关键概念、要点、例子与值得记的地方；',
            '再用语音转写补充解释、例子与强调点；'
        ],
        sections: ['本节速览', '关键概念与定义', '主要内容与要点', '例题/案例与步骤', '易错点与考点', '时间轴要点'],
        rule: '未判定学科：按素材自身形态组织，不要硬套公式或例题。'
    }
}

export const EN_SECTIONS = ['Overview', 'Key Concepts & Definitions', 'New Words & Phrases', 'Skills & Techniques', 'Examples & Analysis', 'Common Pitfalls & Exam Points', 'Timeline']

export function noteSections(family: CourseFamily): string[] {
    return [...ZH_STRATEGIES[family].sections]
}

function pickSections(template: string[], sections: string[] | undefined, timeline: string): string[] {
    const selected = new Set((sections ?? []).filter(section => template.includes(section)))
    const picked = template.filter(section => selected.has(section))
    return picked.length > 0 ? picked : template.filter(section => section !== timeline)
}

const POLITICS_RULE = '思政课程：按「观点—依据—意义」整理，注意区分易混表述，标注辨析题/材料分析题/论述题可能的考法。'

const ZH_MATH_RULES = 'LaTeX 书写规范：行内公式只用 $...$；行间公式用 $$ 独占行、成对出现且前后空行；列表、表格、引用里不写行间公式；多行推导用 \\begin{aligned}...\\end{aligned}；不用 \\(、\\[、\\begin{equation}；只用 KaTeX 支持的语法；所有分界符必须成对。'

const EN_MATH_RULES = 'LaTeX rules: use only $...$ for inline math; write display math with paired $$ on their own lines and blank lines before and after; never write display math inside lists, tables or blockquotes; use \\begin{aligned}...\\end{aligned} for multi-line derivations; never use \\(, \\[, or \\begin{equation}; use only KaTeX-supported syntax; every delimiter must be paired.'

const MAP_SYSTEM = '你是一名擅长帮大学生整理课堂笔记的助教。你会拿到同一讲次、按时间排列的两路素材：带【课件第 N 页】或【视频帧】标记的视觉素材文字（由 PPT 截图或视频关键帧 OCR 得到，可能有识别错误），以及课堂语音转写（口语、可能有错字）。只依据素材整理，不编造；素材里没有的内容写「素材未提及」。' + '\n' + ZH_MATH_RULES

const EN_MAP_SYSTEM = 'You are a teaching assistant who writes university lecture notes. The material is from an English-language course: slide text marked 【课件第 N 页】 (OCR of PPT screenshots, may contain OCR errors) and a lecture transcript (spoken English, may contain typos). Write mainly in English, keep the original English terms, definitions and quotations; Chinese is only for short glosses (e.g. 中文释义). Only use the given material; write 「素材未提及」 when something is absent.' + '\n' + EN_MATH_RULES

const REDUCE_SYSTEM = '你是一名擅长帮大学生整理课堂笔记的助教。请把同一讲次各段的提纲整合成一份学生可以直接抄进笔记本、拿来复习的课堂笔记（Markdown）。只依据素材，不编造；公式用 LaTeX（$...$）；每条关键内容保留来源标注（课件第 N 页 / 视频帧）。' + '\n' + ZH_MATH_RULES

const EN_REDUCE_SYSTEM = 'You are a teaching assistant who writes university lecture notes. Merge the outlines of one English-language lecture into a complete, revision-ready Markdown note. Write MAINLY IN ENGLISH — keep the original English terms, definitions, quotations and examples; Chinese is only for short glosses (e.g. 中文释义). Use LaTeX ($...$) for formulas; keep the source labels (课件第 N 页 / 视频帧); do not invent facts.' + '\n' + EN_MATH_RULES

function classificationLabel(classification?: CourseClassification): string {
    if (!classification) return '未判定'
    return `${classification.family}类${classification.college ? `（${classification.college}）` : ''}`
}

export function transcriptAbnormalMessages(title: string, transcriptText: string, classification?: CourseClassification): PluginLlmMessage[] {
    return [
        {role: 'system', content: '你是课堂文字稿质量审核助手，只回答「是」或「否」。'},
        {
            role: 'user',
            content: `课程讲次：${title}\n课程分类：${classificationLabel(classification)}\n下面是一段课堂文字稿（抽样节选）：\n---\n${transcriptText}\n---\n这篇文字稿中是否存在大量不符合正常表达的语句（语无伦次、前言不搭后语、大量明显错词或与课程无关的词，可能因老师有口音或自动转写质量差导致）？若只是少量口语化表达或个别错字，请回答「否」。只回答「是」或「否」。`
        }
    ]
}

export function transcriptRepairMessages(title: string, transcriptText: string, visualText: string, classification?: CourseClassification, lang: NoteLanguage = 'zh'): PluginLlmMessage[] {
    if (lang === 'en') {
        return [
            {role: 'system', content: 'You are a lecture speech-transcription correction assistant. The lecturer has an accent, so the automatic speech recognition (ASR) transcript may contain many homophone or near-homophone errors, even words completely unrelated to the course (for example, a math term misrecognized as an everyday word). Using the lecture title, course classification and the reliable on-screen OCR text (video frames or slides), infer what the lecturer likely said and output the corrected transcript. Only correct and infer at the language level: fix what is certain, keep the uncertain parts and mark them 疑似; use LaTeX for formulas; output only the corrected transcript body, no explanations.' + '\n' + EN_MATH_RULES},
            {
                role: 'user',
                content: `Lecture: ${title}\nCourse classification: ${classificationLabel(classification)}\nReliable on-screen text (video frames / slide OCR excerpt):\n${visualText || '（无）'}\nOriginal ASR transcript (possibly misrecognized because of the lecturer's accent):\n---\n${transcriptText}\n---\nPlease infer and output the corrected transcript body from the course content and on-screen text; fix what is certain, keep the uncertain parts and mark them 疑似; use LaTeX for formulas; output only the corrected transcript body, no explanations.`
            }
        ]
    }
    return [
        {role: 'system', content: '你是课堂语音转写的校正助手。老师有口音，自动语音识别（ASR）的文字稿可能有大量同音/近音错词，甚至出现与课程完全无关的词（例如把数学术语识别成生活词汇）。请依据课程名称、课程分类与可靠的课堂画面 OCR 文字，推断老师实际可能讲了什么，输出校正后的文字稿。只做语言层面校正与推断；能确定的直接改正，不能确定的保留并标「疑似」；公式用 LaTeX；只输出校正后的文字稿正文，不要解释。' + '\n' + ZH_MATH_RULES},
        {
            role: 'user',
            content: `课程讲次：${title}\n课程分类：${classificationLabel(classification)}\n可靠的课堂画面文字（视频帧/课件 OCR 节选）：\n${visualText || '（无）'}\n原始 ASR 文字稿：\n---\n${transcriptText}\n---\n请依据课程名称、课程分类与可靠的画面文字，推断老师实际可能讲了什么，输出校正后的文字稿正文；能确定的直接改正，不能确定的保留并标「疑似」；公式用 LaTeX；只输出校正后的文字稿正文，不要解释。`
        }
    ]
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
                content: `Lecture: ${title}\nThis is part ${part}/${total} of the material (an English-language course). Write an outline (Markdown list) for this part:\n1. Mainly in English: keep the original English terms, definitions, examples and quotations; Chinese only as short glosses.\n2. Focus on: new words & phrases (word + 中文释义 + example sentence), new concepts, reading/writing/speaking skills and techniques, text structure and key points.\n3. Use LaTeX ($...$) for any formulas.\n4. End each point with its source label (课件第 N 页 / 视频帧); skip greetings and logistics.\n5. Correct obvious OCR/ASR misrecognitions from context; mark uncertain ones as 疑似.\nKeep it within 1200 characters.\n\n---\n${chunk}`
            }
        ]
    }
    const {strategy, extra} = strategyOf(classification)
    const items = [
        ...strategy.map,
        '每条结尾标注来源（课件第 N 页 / 视频帧），不要复述寒暄、点名、设备调试等无关内容；',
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
            {role: 'system', content: 'You are careful lecture-note assistant. Only use the given material. Merge and compress the outlines: deduplicate, keep the English terms, definitions, examples, skills, formulas and source labels. Output Markdown.\n' + EN_MATH_RULES},
            {
                role: 'user',
                content: `Lecture: ${title}\nBelow are the outlines of this lecture in time order. Merge and compress them into a shorter outline (at most 70% of the original), mainly in English, keeping key conclusions, formulas, derivations and source labels.\n\n---\n${outline}`
            }
        ]
    }
    return [
        {role: 'system', content: '你是严谨的课堂笔记整理助手。只依据给定素材，不合并不存在的结论。把多段提纲合并压缩，去重，保留公式与推导步骤、来源标注与主题结构。输出 Markdown。\n' + ZH_MATH_RULES},
        {
            role: 'user',
            content: `课程讲次：${title}\n课程分类：${classificationLabel(classification)}\n下面是按时间顺序的多段提纲，请合并压缩为更短的提纲（不超过原来的七成），保留每段的结论、论点、公式、推导步骤与来源标注。\n\n---\n${outline}`
        }
    ]
}

export function reduceMessages(title: string, outline: string, lang: NoteLanguage = 'zh', classification?: CourseClassification, quick = false, sections?: string[]): PluginLlmMessage[] {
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
        const picked = pickSections(EN_SECTIONS, sections, 'Timeline')
        return [
            {role: 'system', content: EN_REDUCE_SYSTEM},
            {
                role: 'user',
                content: `Lecture: ${title}\nBelow are the outlines of this lecture in time order. Merge them into a complete lecture note, mainly in English, organized under these sections (omit empty ones):\n${picked.map(section => `## ${section}`).join('\n')}\nRequirements: write what a student would really put in a notebook; keep the English wording, definitions and quotations; Chinese only as short glosses; keep the source labels (课件第 N 页 / 视频帧); use LaTeX ($...$) for formulas. Self-test questions are a LOW-PRIORITY optional extra: only add 2–3 short questions at the end when the material suits it (may be omitted; do not pad).\n\n---\n${outline}`
            }
        ]
    }
    const {strategy, extra} = strategyOf(classification)
    const picked = pickSections(strategy.sections, sections, '时间轴要点')
    return [
        {role: 'system', content: REDUCE_SYSTEM},
        {
            role: 'user',
            content: `课程讲次：${title}\n课程分类：${classificationLabel(classification)}${extra ? `\n分类提示：${extra}` : ''}\n下面是同一讲次按时间顺序的各段提纲。请整合为完整课堂笔记，按这些小节组织（没有内容的可省略）：\n${picked.map(section => `## ${section}`).join('\n')}\n要求：面向复习，写学生真正会记在笔记本上的关键语句；${strategy.rule}${extra} 保留来源标注（课件第 N 页 / 视频帧）。自测题是低优先级可选项：只有在素材内容适合时才在文末附 2–3 道简短自测题（可省略，不要为凑题而占用篇幅）。\n\n---\n${outline}`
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

const ENRICH_SYSTEM = '你是大学课程的笔记补全助手。前序步骤已经严格依据三路课堂素材（课件 PPT、视频帧、语音文字稿）整理出下面的课堂笔记；你的任务是「补全与完善」：在不改动素材原有内容与来源标注的前提下，补全笔记中的知识缺口。' + '\n' + ZH_MATH_RULES

const EN_ENRICH_SYSTEM = 'You are a teaching assistant who enriches university lecture notes. The previous steps have already compiled the note below strictly from three classroom sources (slides, video frames and the speech transcript). Your task is to supplement and complete: fill the knowledge gaps in the note without changing the original material content or its source labels.' + '\n' + EN_MATH_RULES

export function enrichMessages(title: string, note: string, lang: NoteLanguage = 'zh', classification?: CourseClassification): PluginLlmMessage[] {
    if (lang === 'en') {
        return [
            {role: 'system', content: EN_ENRICH_SYSTEM},
            {
                role: 'user',
                content: `Lecture: ${title}
Course classification: ${classificationLabel(classification)}
Below is the generated lecture note (strict material reproduction):
---
${note}
---
Please complete and enrich the note while keeping the original text and structure:
1. Find knowledge gaps: places marked 疑似 / 素材未提及 / 素材不完整 / 片段 / 未完成 / 上下文不完整 / 不补写, or places with only a conclusion or formula but no derivation or definition.
2. Supplement with standard university-level course knowledge: finish derivations and calculations (e.g. unfinished integrals, unfinished example steps), and complete concept definitions and applicability conditions.
3. For theorems or conclusions mentioned in the note that clearly need a proof at this course level but have none, add a proof (conditions → conclusion → proof steps with justification).
4. Keep every existing piece of material content and its source labels (课件第 N 页 / 视频帧 / 语音转写) unchanged; mark each addition with (supplement) or (proof supplement); never label added content as a material source.
5. Keep the Markdown section structure and headings of the original note; do not add or remove top-level sections; output the full note (original + additions).
6. If a gap cannot be filled rigorously, leave it unchanged with its original label; write mainly in English at university-course level, avoid childlike explanations; follow the LaTeX rules.`
            }
        ]
    }
    return [
        {role: 'system', content: ENRICH_SYSTEM},
        {
            role: 'user',
            content: `课程讲次：${title}
课程分类：${classificationLabel(classification)}
下面是已生成的课堂笔记（素材复现稿）：
---
${note}
---
请在保持原笔记结构与原文不变的基础上完成补全：
1. 找出知识缺口：标注「疑似」「素材未提及」「素材不完整」「片段」「未完成」「上下文不完整」「不补写」等处，或只有结论/公式而缺少推导与定义的地方。
2. 依据标准的大学课程知识补全：补完推导与计算（例如未算完的积分、未完成的例题步骤），补全概念定义与适用条件。
3. 对笔记中提到、在本课程层次下明显需要证明但未给证明的定理或结论，补充证明（按条件→结论→证明步骤与依据展开）。
4. 原笔记中已有的素材内容与来源标注（课件第 N 页 / 视频帧 / 语音转写）保持原样，不删改；新增内容每处用「（补充）」或「（证明补充）」标注，不得标成素材来源。
5. 保持原笔记的 Markdown 小节结构与标题，不新增或删除大类小节；输出完整笔记（原文 + 补充内容）。
6. 若某处无法严谨补充，则保持原样与原标注；使用大学课程层次的语言，不要使用小学化的词汇解释；公式遵守 LaTeX 规范。`
        }
    ]
}
