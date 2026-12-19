import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {copyFileSync, existsSync, mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join, resolve} from 'node:path'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export function resolveHostRoot(): string {
    const candidates = [process.env.FDUNAV_HOST, '../FduNav-Desktop', '../FduNav-Desktop-main'].filter((item): item is string => !!item)
    for (const candidate of candidates) {
        const root = resolve(here('.'), candidate)
        if (existsSync(join(root, 'src/plugin-sdk/index.ts'))) return root
    }
    throw new Error('找不到宿主源码：请把 FduNav-Desktop 克隆到插件目录的上级（../FduNav-Desktop），或设置环境变量 FDUNAV_HOST')
}

const hostRoot = resolveHostRoot()

const ocrAssets = [
    ['node_modules/tesseract.js/dist/worker.min.js', 'dist/ocr/worker.min.js'],
    ['node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'dist/ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js'],
    ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'dist/ocr/core/tesseract-core-simd-lstm.wasm.js'],
    ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'dist/ocr/core/tesseract-core-lstm.wasm.js'],
    ['node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz', 'dist/ocr/lang/chi_sim.traineddata.gz']
]

export default defineConfig({
    base: './',
    plugins: [{
        name: 'copy-plugin-assets',
        closeBundle() {
            mkdirSync(here('./dist/ocr/core'), {recursive: true})
            mkdirSync(here('./dist/ocr/lang'), {recursive: true})
            copyFileSync(here('./plugin.json'), here('./dist/plugin.json'))
            for (const [from, to] of ocrAssets) copyFileSync(here('./' + from), here('./' + to))
        }
    }, react()],
    resolve: {
        alias: {
            '@fdunav/sdk': join(hostRoot, 'src/plugin-sdk/index.ts'),
            '@host': hostRoot
        }
    },
    build: {outDir: 'dist', emptyOutDir: true, target: 'chrome120'}
})
