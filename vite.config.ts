import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {copyFileSync, mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
    base: './',
    plugins: [{
        name: 'copy-plugin-json',
        closeBundle() {
            mkdirSync(here('./dist'), {recursive: true})
            copyFileSync(here('./plugin.json'), here('./dist/plugin.json'))
        }
    }, react()],
    resolve: {
        alias: {
            '@fdunav/sdk': here('../FduNav-Desktop-main/src/plugin-sdk/index.ts')
        }
    },
    build: {outDir: 'dist', emptyOutDir: true, target: 'chrome120'}
})
