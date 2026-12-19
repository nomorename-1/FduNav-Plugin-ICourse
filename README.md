# FduNav 插件：iCourse 课堂笔记

在 FduNav 里浏览本人复旦 iCourse 课程与讲次、查看文字稿与课件截图，并把 **课件 OCR 文字 + 课堂文字稿** 一起交给宿主模型整理成 Markdown 课堂笔记的本地插件。

## 功能

- **我的课程**：读取当前账号在 iCourse 上的课程（account-profile 接口）；另有「全站搜索」可检索某学期的全部课程。
- **讲次列表**：按课程读取讲次（年月日树），标注是否有回放。
- **文字稿**：读取 iCourse 平台自动转写（语音识别）的分段文字，带时间戳。
- **课件 PPT**：读取平台「视频 → PPT」课件索引与截图（原图），按需加载；生成笔记时对课件截图做中文 OCR（tesseract.js wasm，随插件打包，离线可用），识别结果按页显示并参与笔记。
- **课堂笔记**：素材 = 课件 OCR 文字（【课件第 N 页】）+ 语音文字稿（[mm:ss]），按时间合并；由宿主 LLM（需授予 `llmGenerate`）分块提炼再归并成「学生笔记本」式 Markdown：本节速览 / 关键概念与定义 / 定理与公式（含推导）/ 例题与解题步骤 / 易错点与考点 / 自测题 / 时间轴要点；每条保留来源标注，公式用 LaTeX。可编辑、保存（插件 storage）、复制。
- **进度与分步输出**：进度条（阶段 + 百分比 + 已用时间）；OCR 逐页进度；每段提纲完成后在「过程稿」面板可展开查看；终稿流式写入编辑区；可随时停止。

- **Markdown 预览**：笔记 tab 支持「预览 / 编辑」切换；预览用 react-markdown + remark-gfm + remark-math + KaTeX 渲染（公式排版）；生成进入终稿阶段时自动切到预览并流式渲染。
- **预计时间**：进度条旁显示「预计还需 …」——OCR 按已识别页平均耗时估算，提炼/归并按已完成块平均耗时 + 末次归并估算；实测耗时记入 settings 供下次估算。
- **OCR 预处理与缓存**：OCR 前对截图放大（1.5×–2×，目标宽 1600）、灰度化并提高对比度；识别结果按讲次存 storage（`ocr:<courseId>:<lectureId>`，版本号 `OCR_VERSION`，最多保留 20 讲），再次生成/重开插件直接复用，不再等待 6–14 分钟。
- **调研文档**：`docs/note-skills-survey.md`——GitHub 上「课堂笔记 Skill」的项目、功能与本插件的借鉴结论。
- **课件去重与文字稿清洗**：OCR 时相同图片（dataUrl 相同）直接复用上次文字、不再识别；合并素材时文本相同的幻灯片只保留第一次；文字稿在合并前过滤「嗯/啊/好的」等语气词短段与连续重复段。课件超过 200 页时均匀抽样 200 页 OCR（如微积分AⅠ 有 1966 页截图）。
- **OCR 预处理（折中）**：不放大原图（1280×720 保持原尺寸），只做灰度 + 对比度增强；仅当原图宽 < 1024 时放大到 1280。实测 96 页约 218 秒（≈2.3 s/页）。
- **英语课笔记**：自动检测素材语言（拉丁字母占比 ≥ 50% 判为英语课）；英语课笔记以英文为主（保留英文术语、定义、例句与引用），中文只作简短释义；小节为 Overview / Key Concepts & Definitions / **New Words & Phrases（单词—中文释义—例句）** / **Skills & Techniques** / Examples & Analysis / Common Pitfalls & Exam Points / Timeline，自测题为低优先级可选项。
- **容错**：单页课件图片读取失败（重试 3 次后仍失败）会跳过并继续，不中断 OCR；完成提示会注明跳过的页数。
- **侧栏图标**：`square-pen`（避免与其它插件的 `book` 图标重复）。
- **近似去重**：OCR 前对每页算 9×8 感知哈希（dHash，64 位），与已识别页的汉明距离 ≤ 3 视为近似重复 → 跳过 OCR 直接复用其文字；合并素材时再按「去空白/标点归一化后的字符二元组 Dice ≥ 0.9」去重，若后页文字比前页长 10% 以上则替换为更全的那份。
- **课程分类策略**：用平台数据判 文/理/工/医/通用，精确到学院（开课院系 `KkxyName`/`structure_name` → 大类），院系缺失时回退课程代码前缀、课程名。文科用「核心概念与观点 / 论证脉络 / 考点与答题要点」结构（思政课追加「观点—依据—意义」与辨析/论述考法），理科用「定理与公式（含推导）/ 例题与解题步骤」，工科用「原理·定理与公式 / 方法·流程·设计步骤 / 工程应用与实例」，医科用「结构功能 / 诊断与鉴别 / 临床表现与处理」。生成完成提示会标出分类。
- **通识/公共基础课**：课程名含「实践教育、劳动教育、军训、军事理论、国家安全教育、心理健康、体育、入学教育…」时优先归「通识」类（不看开课院系），用「核心概念与要点 / 重要史实·人物·事件 / 规则·方法·实务 / 案例与分析 / 易错点与考核要点」结构，不套用专业课的公式推导或例题。
- **讲次视频信息**：解析 `get-sub-info` 的 `duration` / `playurl` / `video_list` / `is_m3u8`（讲次头部显示「视频 时长」），为后续关键帧功能备好数据；笔记素材仍以平台 PPT 截图 + 文字稿为主。
- **高级设置 / 视频抽帧（实验，默认关）**：顶部「高级设置」弹窗可开启视频抽帧模式并设置采样间隔（10/20/30/60 秒）、帧宽（1280/960/640）、最多帧数（10–400）。开启后通过宿主 `media.open` 同源代理拉取视频关键帧 → dHash 去重 → OCR → 形成「视频帧 mm:ss」素材，替代平台课件截图 OCR；失败自动回退截图。宿主未提供 `media.open` 时选项置灰。
- **识别策略（高级设置）**：识别方式可选 **自动**（默认，平台截图 OCR 可读性 ≥50% 直接用截图 OCR；否则视频抽帧 OCR 预筛，差帧才送视觉）、**仅 OCR**、**视觉模型**；视觉范围可选 **黑板自动框选（默认，视觉模型先框出黑板/投影区域，失败回退上 70% 裁剪）** / 整帧；相关度阈值默认 0.15；抽帧默认 20s × 60 帧。
- **并行提速**：OCR 用 2 个 tesseract worker 并行；提炼要点（map）2 路并发（宿主插件 LLM 并发上限已放宽到 4）。
- **文字稿互证**：自动模式下，平台截图 OCR 先抽 10 页试读，与文字稿做术语重合度（CJK bigram + 英文词）检查；可读性 <50% 或重合率 < 阈值（默认 0.15，高级设置可调）即判「OCR 与文字稿不符」→ 提前停掉剩余 OCR，改走视频帧视觉。
- **顺序任务进度**：生成时按队列依次执行「读取素材 → 取关键帧(可选) → 识别文字 → 提炼要点 → 合并提纲(可选) → 生成最终笔记」，同一时刻只有一条进度条，每个任务独立 0–100%，完成后重置进入下一个；显示 步骤 x/y、当前任务百分比（两位小数）、本步详情、已用、本步还需、**总共还需** 与下一步。
- **打开 iCourse 原页**：在内置浏览器窗口中打开该讲次的 iCourse 回放页。

## 权限

- `llmGenerate`：调用宿主模型的文本生成。
- 外部访问：`net`、`fudan-uis`、`browser`；`hostPermissions` 只声明 `https://icourse.fudan.edu.cn`。

## 前置条件

1. FduNav 已登录复旦统一身份账号。
2. 已连接可访问 iCourse 的校园网络（icourse.fudan.edu.cn 只在校园网内有 DNS 记录）。
3. **iCourse 会话**：iCourse 接口需要 iCourse 自己的登录 Cookie，宿主账号 jar 里默认没有。目前宿主唯一会完成 iCourse 登录并把 Cookie 写回账号 jar 的路径，是内置的「课程回放」：在 FduNav 日历里对任意一门课点一次「课程回放」，完成后插件即可访问 iCourse 接口（Cookie 失效后需再点一次）。
4. 宿主设置中已启用 LLM（生成笔记需要）。

## 开发与构建

插件与宿主快照目录并排放置（默认相对路径 `../FduNav-Desktop-main/src/plugin-sdk/index.ts` 作为 SDK 来源，见 `vite.config.ts` 与 `tsconfig.json`）。

```bash
npm install
npm run typecheck
npm run test
npm run build
```

构建产物在 `dist/`（`index.html`、`assets/`、`ocr/`、`plugin.json`）。在 FduNav 「设置 → 插件 → 安装插件 → 从文件夹安装」选择 `dist/`（目录约 13 MB，含 OCR 内核与中文语言包）。

## 目录

- `src/api/`：iCourse HTTP 封装（`icourse.ts`）、响应解析（`parse.ts`）、诊断探针（`probe.ts`）
- `src/notes/`：素材合并（`material.ts`）、分块（`chunk.ts`）、提示词（`prompts.ts`）、生成管线（`generate.ts`）、OCR（`ocr.ts` / `ocr-text.ts`）
- `src/store.ts`：storage 键与读写
- `tests/`：vitest 单测（解析器、素材合并、分块、提示词、生成管线、宿主 manifest 校验）

## 已知限制

- 仅支持校园网（未实现 WebVPN）。
- 只读：不提交、不修改 iCourse 数据。
- 课件 OCR 使用 tesseract chi_sim（best_int），对含图表的幻灯片识别噪声较大；iCourse 的 AI「PPT 描述」接口实测返回空数组，暂无可直接使用的幻灯片文字。
- iCourse 课件图片偶尔响应很慢（实测可达约 30 秒），图片请求超时设为 60 秒并自动重试一次。
- OCR 结果只保存在内存（切换讲次/重开插件需重新识别，约 3–6 分钟/99 页）。
- v1 不做课表联动。
- iCourse 接口为平台内部接口，字段变化需要同步调整 `src/api/parse.ts`。
## 安装

- 从插件市场安装（上架后）：FduNav → 设置 → 插件 → 市场 → iCourse 课堂笔记。
- 本机安装：`npm run build` 后，在 FduNav 插件管理选择「从文件夹安装」`dist/`，或 `npm run package` 生成 `package.zip` 后「从压缩包安装」。

## 构建与自检

```bash
npm install
npm run typecheck
npm run test
npm run build
npm run package    # 生成 package.zip（zip 根 = dist 根）
npm run selfcheck  # 上架标准自检（manifest / 资源 / zip 结构 / 体积）
```

构建需要宿主源码：把 `FduNav-Desktop` 克隆到插件目录的上级目录（`../FduNav-Desktop`），或设置环境变量 `FDUNAV_HOST`（本机也兼容 `../FduNav-Desktop-main`）。

## 许可证

AGPL-3.0（见 [LICENSE](./LICENSE)）。

## 发布检查

见 [docs/market-checklist.md](./docs/market-checklist.md)。