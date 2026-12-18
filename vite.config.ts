import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {copyFileSync, mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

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
            '@fdunav/sdk': here('../FduNav-Desktop-main/src/plugin-sdk/index.ts')
        }
    },
    build: {outDir: 'dist', emptyOutDir: true, target: 'chrome120'}
})
