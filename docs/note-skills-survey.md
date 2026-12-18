# GitHub 上的「课堂笔记 Skill」调研

检索词：class notes skill / lecture notes skill / 课堂笔记 skill / video class notes skill（2026-12，star 为当时数字）。

| 仓库 | 输入 | 核心功能 / 流程 | 输出 | 可借鉴点 |
|---|---|---|---|---|
| [orhoncan/lecture-notes-skill](https://github.com/orhoncan/lecture-notes-skill) (6★) | 主题、教学大纲（PDF/图片/文本） | 六个“智能体”串行：Research → Structure → Content → Quiz → Visual → Interactive；按 100/200/300 难度分级；支持土耳其语/英语 | Obsidian 兼容 Markdown + LaTeX/TikZ + 练习 | 先定大纲再写内容；按难度控制公式深度；配自测题 |
| [SaB11F/lecture-notes-skill](https://github.com/SaB11F/lecture-notes-skill) (2★) | 讲义 PDF / PPTX / Beamer / 扫描件 | 脚本抽文本：去页脚、把叠层页合并（176 页 → 58 张真幻灯片）；输出“讲解式”笔记：精确定义、SVG 图、每道练习留作答区并给解答 | 打印就绪的 PDF 学习手册（HTML/CSS → PDF） | **去重叠层/重复页**（我们 OCR 可按图片哈希或 OCR 文本去重，省时间）；解释“为什么”，不只抄要点 |
| [ljim17502-hub/clean-lecture-notes-skill](https://github.com/ljim17502-hub/clean-lecture-notes-skill) (2★) | 录音转写（ASR）/会议记录/飞书文档 + 课件 | 先把逐字稿**清洗**（口头语、重复片段、ASR 噪声、断句），再**以课件为骨架**生成复习笔记；Mermaid 思维导图；可选写回飞书；有成套质量 checklist 与校验脚本 | 清洗稿 + 复习笔记 | **先清洗文字稿**（我们可在素材合并前过滤“嗯/啊/…”噪音段）；“课件给骨架、转写给讲解”的双素材结构 |
| [huichiy/obsidian-lecture-notes-skill](https://github.com/huichiy/obsidian-lecture-notes-skill) (2★) | 课件 PDF/PPT/截图/粘贴文本 | 多模式路由：GENERATE（生成）/ LINT（体检）/ CANVAS（知识图谱）/ REVISION（考试复习包）/ TRACKER（数据库视图）；原子概念笔记 | Obsidian 笔记系统 + Canvas + 考试复习包 | 模式化（生成/检查/复习）；原子概念拆分；跨讲次汇总 |
| [Feilx-99/video-class-notes-skill](https://github.com/Feilx-99/video-class-notes-skill) | B 站/YouTube/本地视频链接 | “学生视角”视频笔记：元信息头、**章节总览表（#/时间/章节）**、知识点小节（粗体时间段 + 要点 + 金句）、关键截图同目录、**自测题（答案另列文末）**；多 P 分章 | .md + 截图目录 | 章节总览表；自测题答案放文末；截图与笔记同目录 |
| [turetegeblocfaun-star/peng-professional-notes-skill](https://github.com/turetegeblocfaun-star/peng-professional-notes-skill) (8★) | 会议/课堂/讲座/网页/PDF/图片/代码仓库/文件夹 | 多源摄取 → 知识提炼、案例拓展、决策与行动项；输出 Obsidian md / Base 数据视图 / JSON Canvas 知识图谱 / LLM Wiki；规定单一主输出模式 + 来源可追溯、推断标记 | Obsidian 知识库成品 | 可追溯（来源引用）、不确定标记（“推断/存疑”）；单一主输出避免重复写入 |
| [Yubai-OwQ/lecture-notes-skill](https://github.com/Yubai-OwQ/lecture-notes-skill) | 课件 PDF/PPTX/PPT/DOCX | 脚本提取 → 单文件 HTML 精讲讲义：中文正文配英文术语、类比讲解、**考点/易错标注**、**即时判分自测题**、一页纸复习卡；杂志式版式（导轨目录/阅读进度/掌握度） | 自包含单文件 HTML | 考点/易错显式标注；一页纸复习卡；自测题带答案 |
| [biswarupbiswas/lecture-notes-skill](https://github.com/biswarupbiswas/lecture-notes-skill) | 课程材料 | Claude Code skill：写“简短、完整、像人写”的讲义 → LaTeX → PDF | LaTeX / PDF | 控制篇幅与文风 |
| [IftekharulHaque/lecture-notes-skill](https://github.com/IftekharulHaque/lecture-notes-skill) (1★) | 脏转写（messy transcript） | “Messy transcript in, study-ready Word notes out”，Claude Code 与 Codex 都能用 | Word 文档 | 面向“脏转写”的清洗与成稿 |
| [taskyoooo/lecture-notes-skill](https://github.com/taskyoooo/lecture-notes-skill) | 中文课堂逐字稿 | 可回查、可修订的中文课堂讲义整理：逐字稿 → 导图、图表与 PDF 核查 | 中文讲义 + 图表 | 可回查（逐段对应原文） |

## 对本插件的直接结论（v0.3 已采纳 / 待办）

- 已采纳：以课件为骨架 + 文字稿补充（ljim 的“课件给骨架”）；每条保留来源标注；课件/文字稿双素材按时间合并。
- 待办/可选：
  1. 合并前**清洗文字稿**：过滤“嗯/啊/好”等无意义短段（减少 12000 字符的无效 chunk；本讲文字稿里这类噪声很多）。
  2. **课件去重**：同一张幻灯片 OCR 文本重复时只保留一次（或对图片 dataUrl 做哈希去重），可明显省 OCR 时间。
  3. 提示词里加「章节总览表（时间 → 内容）」与「自测题答案放文末」。
  4. 明确标注「考点 / 易错」（v0.2 已有“易错点与考点”小节）。
