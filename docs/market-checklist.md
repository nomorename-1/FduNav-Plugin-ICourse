# 接入 FduNav 插件市场 · 标准与自检清单

依据：宿主 `CPJiNan/FduNav-Desktop` 的 `docs/development.md`（发布插件）、`src/main/plugin-registry.ts`、`src/main/plugin-update.ts`、`src/main/plugin-store.ts`、`src/main/plugin-archive.ts`。

## 一、宿主市场接入规则（硬性）

| 要求 | 说明 |
|---|---|
| 独立 GitHub 仓库 + 根目录 `plugin.json` | 市场安装时读 `raw.githubusercontent.com/<owner>/<repo>/HEAD/plugin.json`，其 `id` 必须与市场条目一致 |
| `plugins.json` 条目 | `id`（小写点分段，≤64）、`name`（≤80）、`description`（≤280）、`repo`（`https://github.com/owner/name`）；`author` 由 owner 推导；重复 id 会被跳过 |
| GitHub Release | 非 draft、非 prerelease；资产名必须正好是 `package.zip`（uploaded、0 < size ≤ 256 MiB）；tag 去掉 `v` 即版本号 |
| 版本一致 | 更新安装时要求 release tag 版本 = zip 内 `plugin.json` 的 `version` |
| 包结构 | `package.zip` 根 = `plugin.json` + `index.html` + 资源（不能多一层 `dist/`）；≤ 10000 个文件 |
| 从文件夹安装上限 | 64 MiB（dist 体积） |
| 插件清单字段 | API v2：`apiVersion: 2`、`id`、`name`、`version`（SemVer）、`description`、`pages`（id/title/entry/icon）；可选 `main`（后台入口 `.js`/`.mjs`/`.cjs`）与 `dependencies`；不再使用 `permissions`、`hostPermissions`、`accessPermissions`、`operations` |

## 二、仓库发布前自检（本仓库）

- [ ] `plugin.json` 与 `package.json` 版本一致（当前 0.6.0）
- [ ] `LICENSE` = AGPL-3.0（与宿主一致；插件 import 宿主 plugin-sdk / shared 源码）
- [ ] `README.md`：安装方式、权限说明、数据与隐私、已知限制、构建方式
- [ ] `revise.txt` 等内部笔记不进 git（已 `git rm --cached` 并加入 .gitignore）
- [ ] 构建不依赖写死的宿主目录：`FDUNAV_HOST` 或同级 `../FduNav-Desktop`（也兼容 `../FduNav-Desktop-main`）
- [ ] `npm run typecheck` / `npm test`（含宿主 manifest parser 校验）/ `npm run build` 通过
- [ ] `npm run package` 生成 `package.zip`（根目录 68 个文件，约 6.9 MiB）
- [ ] `npm run selfcheck` 全部通过（manifest 字段/图标/权限/License/dist 资源/CSP 内联脚本/zip 结构/体积）
- [ ] 真机：从压缩包/URL 安装 → 启用（权限确认）→ 打开页面 → 我的课程 → 生成笔记正常
- [ ] 卸载后无残留（插件卸载会清 storage/secrets 与目录）

## 三、上架步骤（对外动作，需所有者同意后执行）

1. `gh repo create nomorename-1/FduNav-Plugin-ICourse --public` 并 push `main`（含 LICENSE、README、src、scripts、plugin.json、tests、docs；不含 dist/、package.zip、revise.txt）。
2. 打 tag `v0.6.0`，创建 Release（非 draft/非 prerelease），上传 `package.zip`，Release notes 写变更。
3. `gh repo fork CPJiNan/FduNav-Desktop`（当前账号只有读权限）。
4. 在 fork 的 `plugins.json` 追加条目并更新 `updatedAt`：
   在 `plugins.json` 的 `plugins` 数组末尾追加（2 空格缩进、字段顺序与现有条目一致：id / name / description / repo），并把 `updatedAt` 改为提交时刻（UTC，形如 `2026-12-19T05:14:50Z`）：

   ```json
    {
      "id": "org.fdunav.icourse-notes",
      "name": "iCourse 课堂笔记",
      "description": "在 FduNav 中浏览复旦 iCourse 课程与讲次，OCR 课件截图并结合文字稿生成 Markdown 课堂笔记。",
      "repo": "https://github.com/nomorename-1/FduNav-Plugin-ICourse"
    }
   ```

   完整补丁后的文件预览见 `docs/plugins.json.patched.json`（共 13 条，含新条目）。
5. 向 `CPJiNan/FduNav-Desktop:main` 提 PR（只改 `plugins.json`，约 +6 行），PR 描述参照已合并 PR #81：

   ```markdown
   ## 新增插件
   - 插件 ID：`org.fdunav.icourse-notes`
   - 仓库：https://github.com/nomorename-1/FduNav-Plugin-ICourse
   - 最新版本：`v0.6.0`
   - Release：https://github.com/nomorename-1/FduNav-Plugin-ICourse/releases/tag/v0.6.0

   ## 检查
   - 仓库根目录存在 `plugin.json`，`id` 为 `org.fdunav.icourse-notes`，版本为 `0.6.0`
   - `v0.6.0` 的 Release 已发布，资产 `package.zip` 可下载，且不是 draft 或 prerelease
   - 已在 `plugins.json` 中添加插件条目，并更新 `updatedAt`
   - 本机 FduNav 已安装该插件并验证可加载
   ```

## 四、已知限制（PR 中建议注明）

- iCourse 接口需要 iCourse 自己会话：首次需在 FduNav 日历对任意一门课点一次「课程回放」完成 iCourse 登录（Cookie 写回宿主账号 jar），Cookie 失效后需再点一次。
- 仅校园网可用（未实现 WebVPN）。
- 只读 iCourse；OCR 在本地（tesseract chi_sim），文本交给宿主 LLM 生成笔记。
- 课件超过 200 页时均匀抽样；OCR 结果按讲次缓存（最多 20 讲）。
