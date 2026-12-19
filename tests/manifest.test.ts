import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {describe, expect, it} from 'vitest'
import {parsePluginManifest} from '../../FduNav-Desktop-main/src/main/plugin-manifest'

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../plugin.json', import.meta.url)), 'utf8'))

describe('plugin.json against the host manifest parser', () => {
    it('is accepted by FduNav parsePluginManifest', () => {
        const parsed = parsePluginManifest(manifest)
        expect(parsed.id).toBe('org.fdunav.icourse-notes')
        expect(parsed.apiVersion).toBe(1)
        expect(parsed.pages).toEqual([{id: 'icourse', title: 'iCourse 课堂笔记', entry: 'index.html', icon: 'square-pen'}])
        expect(parsed.permissions).toEqual(['llmGenerate'])
        expect(parsed.hostPermissions).toEqual(['https://icourse.fudan.edu.cn'])
        expect(parsed.accessPermissions).toEqual(['net', 'fudan-uis', 'browser'])
        expect(parsed.widgets).toEqual([])
        expect(parsed.views).toEqual({})
    })
})