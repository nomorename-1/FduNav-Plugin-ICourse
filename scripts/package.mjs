import {readdir, readFile, writeFile} from 'node:fs/promises'
import {join, relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {crc32, deflateRawSync} from 'node:zlib'

const rootDir = fileURLToPath(new URL('../', import.meta.url))
const dist = join(rootDir, 'dist')
const destination = join(rootDir, 'package.zip')
const MAX_PACKAGE = 256 * 1024 * 1024

const rootManifest = await readFile(join(rootDir, 'plugin.json'), 'utf8')
let distManifest
try {
    distManifest = await readFile(join(dist, 'plugin.json'), 'utf8')
} catch {
    throw new Error('dist/plugin.json 不存在，请先执行 npm run build')
}
if (rootManifest !== distManifest) throw new Error('dist/plugin.json 与根目录 plugin.json 不一致，请重新构建')

const files = []
async function collect(path) {
    for (const entry of await readdir(path, {withFileTypes: true})) {
        const file = join(path, entry.name)
        if (entry.isDirectory()) await collect(file)
        else if (entry.isFile()) files.push(file)
        else throw new Error('无效的插件文件：' + file)
    }
}
await collect(dist)
if (!files.length || files.length > 10000) throw new Error('插件包文件数量无效：' + files.length)

const local = []
const central = []
let offset = 0
let plainTotal = 0
for (const file of files.sort()) {
    const name = Buffer.from(relative(dist, file).replaceAll('\\', '/'))
    const bytes = await readFile(file)
    plainTotal += bytes.length
    const data = deflateRawSync(bytes)
    const checksum = crc32(bytes)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x800, 6)
    header.writeUInt16LE(8, 8)
    header.writeUInt32LE(checksum, 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(name.length, 26)
    const directory = Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50, 0)
    directory.writeUInt16LE(20, 4)
    directory.writeUInt16LE(20, 6)
    directory.writeUInt16LE(0x800, 8)
    directory.writeUInt16LE(8, 10)
    directory.writeUInt32LE(checksum, 16)
    directory.writeUInt32LE(data.length, 20)
    directory.writeUInt32LE(bytes.length, 24)
    directory.writeUInt16LE(name.length, 28)
    directory.writeUInt32LE(offset, 42)
    local.push(header, name, data)
    central.push(directory, name)
    offset += header.length + name.length + data.length
}
const directory = Buffer.concat(central)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054b50, 0)
end.writeUInt16LE(files.length, 8)
end.writeUInt16LE(files.length, 10)
end.writeUInt32LE(directory.length, 12)
end.writeUInt32LE(offset, 16)
await writeFile(destination, Buffer.concat([...local, directory, end]))
if (plainTotal > MAX_PACKAGE) throw new Error('插件包超过 256 MiB')
console.log('package.zip 已生成：' + files.length + ' 个文件，原始 ' + (plainTotal / 1048576).toFixed(1) + ' MiB')
