# FduNav 插件：iCourse 课堂笔记

在 FduNav 里浏览本人复旦 iCourse 课程与讲次、查看文字稿与课件截图，并调用宿主模型把课堂内容整理成 Markdown 课堂笔记的本地插件。

## 功能

- **我的课程**：读取当前账号在 iCourse 上的课程（account-profile 接口）；另有「全站搜索」可检索某学期的全部课程。
- **讲次列表**：按课程读取讲次（年月日树），标注是否有回放。
- **文字稿**：读取 iCourse 平台自动转写（语音识别）的分段文字，带时间戳。
- **课件 PPT**：读取平台「视频 → PPT」课件索引与截图（原图），按需加载（最多前 60 张）。
- **课堂笔记**：优先用课件索引中的文字；若索引没有文字（当前实测：iCourse 只有截图、没有文字），回退到文字稿。由宿主 LLM（需授予 `llmGenerate`）分块提炼再归并成 Markdown；可编辑、保存（插件 storage）、复制。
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

构建产物在 `dist/`（`index.html`、`assets/`、`plugin.json`）。在 FduNav 「设置 → 插件 → 安装插件 → 从文件夹安装」选择 `dist/`。

## 目录

- `src/api/`：iCourse HTTP 封装（`icourse.ts`）、响应解析（`parse.ts`）、诊断探针（`probe.ts`）
- `src/notes/`：素材适配（`material.ts`）、分块（`chunk.ts`）、提示词（`prompts.ts`）、生成管线（`generate.ts`）
- `src/store.ts`：storage 键与读写
- `tests/`：vitest 单测（解析器、分块、提示词、生成管线、宿主 manifest 校验）

## 已知限制

- 仅支持校园网（未实现 WebVPN）。
- 只读：不提交、不修改 iCourse 数据。
- 课件 PPT 索引只有图片、没有文字，因此笔记素材目前实际来自文字稿；未做 OCR/ASR。
- v1 不做课表联动。
- iCourse 接口为平台内部接口，字段变化需要同步调整 `src/api/parse.ts`。
