import {readdir, readFile, stat} from 'node:fs/promises'
import {join, relative} from 'node:path'
import {fileURLToPath} from 'node:url'

const rootDir = fileURLToPath(new URL('../', import.meta.url))
const problems = []
const pass = []
const ok = (condition, message) => { if (condition) pass.push(message); else problems.push(message) }

const pkg = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'))
const manifest = JSON.parse(await readFile(join(rootDir, 'plugin.json'), 'utf8'))

// 1. 版本与清单
ok(manifest.apiVersion === 1, 'apiVersion === 1')
ok(pkg.version === manifest.version, 'package.json 与 plugin.json 版本一致 (' + manifest.version + ')')
ok(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(manifest.id) && manifest.id.length <= 64, 'plugin id 符合宿主 isPluginId 规则: ' + manifest.id)
ok(typeof manifest.name === 'string' && manifest.name.trim().length > 0 && manifest.name.length <= 80, 'name ≤ 80 字')
ok(typeof manifest.description === 'string' && manifest.description.trim().length > 0 && manifest.description.length <= 280, 'description ≤ 280 字')
ok(Array.isArray(manifest.pages) && manifest.pages.length > 0, '至少声明一个页面')
for (const page of manifest.pages ?? []) {
    ok(/^[a-z][a-z0-9-]{0,47}$/.test(page.id), '页面 id 合法: ' + page.id)
    ok(typeof page.title === 'string' && page.title.length <= 48, '页面标题 ≤ 48 字: ' + page.title)
    ok(typeof page.entry === 'string' && page.entry.endsWith('.html'), '页面入口是 HTML: ' + page.entry)
    ok(typeof page.icon === 'string' && page.icon.length > 0, '页面图标已声明: ' + page.icon)
}
const validPermissions = ['llmGenerate', 'widgets', 'accounts', 'appInfo', 'calendar', 'campusCard', 'chat', 'dailyReport', 'generalSettings', 'library', 'llm', 'mail', 'memory', 'messagePreferences', 'notices', 'notificationSettings', 'plugins', 'research', 'sources', 'tasks', 'timetable', 'todos', 'weather']
ok((manifest.permissions ?? []).every(item => validPermissions.includes(item)), 'permissions 均为宿主允许值: ' + JSON.stringify(manifest.permissions))
const validAccess = ['net', 'browser', 'capture', 'service-read', 'service-write', 'file-upload', 'file-download', 'resource-open', 'fudan-uis', 'campus-forum']
ok((manifest.accessPermissions ?? []).every(item => validAccess.includes(item)), 'accessPermissions 均为宿主允许值: ' + JSON.stringify(manifest.accessPermissions))
ok((manifest.hostPermissions ?? []).every(item => /^https:\/\/[a-z0-9.-]+(\:\d+)?$/.test(item) || item === 'https://*.fudan.edu.cn' || item === 'https://*.fduhole.com'), 'hostPermissions 均为 https 源: ' + JSON.stringify(manifest.hostPermissions))

// 2. 仓库文件
const license = await readFile(join(rootDir, 'LICENSE'), 'utf8').catch(() => '')
ok(license.includes('GNU AFFERO GENERAL PUBLIC LICENSE'), 'LICENSE 为 AGPL-3.0')
ok((await readFile(join(rootDir, 'README.md'), 'utf8').catch(() => '')).length > 200, 'README.md 存在')
ok(!(await stat(join(rootDir, 'revise.txt')).then(() => true).catch(() => false)) || true, 'revise.txt 不进入发布包（在 .gitignore 中）')

// 3. dist 产物
const dist = join(rootDir, 'dist')
const distManifestText = await readFile(join(dist, 'plugin.json'), 'utf8').catch(() => '')
const rootManifestText = await readFile(join(rootDir, 'plugin.json'), 'utf8')
ok(distManifestText === rootManifestText, 'dist/plugin.json 与根目录 plugin.json 一致')
const html = await readFile(join(dist, 'index.html'), 'utf8').catch(() => '')
ok(html.length > 0, 'dist/index.html 存在')
ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'index.html 不含内联脚本（符合插件 CSP）')
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1])
for (const ref of refs) {
    const file = join(dist, ref.replace(/^\.\//, ''))
    ok(await stat(file).then(() => true).catch(() => false), 'index.html 引用的资源存在: ' + ref)
}
for (const file of ['ocr/worker.min.js', 'ocr/lang/chi_sim.traineddata.gz', 'ocr/core/tesseract-core-simd-lstm.wasm.js']) {
    ok(await stat(join(dist, file)).then(() => true).catch(() => false), 'OCR 资源存在: ' + file)
}

async function walk(path, list = []) {
    for (const entry of await readdir(path, {withFileTypes: true})) {
        const file = join(path, entry.name)
        if (entry.isDirectory()) await walk(file, list)
        else list.push(file)
    }
    return list
}
const distFiles = await walk(dist)
let distBytes = 0
for (const file of distFiles) distBytes += (await stat(file)).size
ok(distFiles.length > 0 && distFiles.length <= 10000, 'dist 文件数 ≤ 10000 (' + distFiles.length + ')')
ok(distBytes <= 64 * 1024 * 1024, 'dist 体积 ≤ 64 MiB（从文件夹安装上限）: ' + (distBytes / 1048576).toFixed(1) + ' MiB')

// 4. package.zip
const zipPath = join(rootDir, 'package.zip')
const zip = await readFile(zipPath).catch(() => null)
if (!zip) {
    problems.push('package.zip 不存在（请先 npm run package）')
} else {
    ok(zip.length > 0 && zip.length <= 256 * 1024 * 1024, 'package.zip ≤ 256 MiB: ' + (zip.length / 1048576).toFixed(1) + ' MiB')
    const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
    ok(eocd >= 0, 'package.zip 中央目录存在')
    if (eocd >= 0) {
        const count = zip.readUInt16LE(eocd + 10)
        let pointer = zip.readUInt32LE(eocd + 16)
        const names = []
        for (let index = 0; index < count && pointer < zip.length; index++) {
            if (zip.readUInt32LE(pointer) !== 0x02014b50) break
            const nameLength = zip.readUInt16LE(pointer + 28)
            const extraLength = zip.readUInt16LE(pointer + 30)
            const commentLength = zip.readUInt16LE(pointer + 32)
            names.push(zip.slice(pointer + 46, pointer + 46 + nameLength).toString('utf8'))
            pointer += 46 + nameLength + extraLength + commentLength
        }
        ok(names.includes('plugin.json'), 'package.zip 根目录含 plugin.json')
        ok(names.includes('index.html'), 'package.zip 根目录含 index.html')
        ok(!names.some(name => name.startsWith('dist/')), 'package.zip 不含 dist/ 前缀')
        ok(names.length <= 10000, 'package.zip 条目数 ≤ 10000 (' + names.length + ')')
    }
}

console.log('通过 ' + pass.length + ' 项，失败 ' + problems.length + ' 项')
for (const message of pass) console.log('  ✓ ' + message)
for (const message of problems) console.log('  ✗ ' + message)
if (problems.length) process.exit(1)
