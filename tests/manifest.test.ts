import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {describe, expect, it} from 'vitest'
import {parsePluginManifest} from '@host/src/main/plugin-manifest'

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../plugin.json', import.meta.url)), 'utf8'))

describe('plugin.json against the host manifest parser', () => {
    it('is accepted by FduNav parsePluginManifest', () => {
        const parsed = parsePluginManifest(manifest)
        if (parsed.apiVersion !== 2) throw new Error('expected API v2 manifest')
        expect(parsed.id).toBe('org.fdunav.icourse-notes')
        expect(parsed.apiVersion).toBe(2)
        expect(parsed.pages).toEqual([{id: 'icourse', title: 'iCourse 课堂笔记', entry: 'index.html', icon: 'square-pen'}])
        expect(parsed.dependencies).toEqual({})
        expect(parsed.widgets).toEqual([])
        expect(parsed.views).toEqual({})
        expect(parsed.main).toBeUndefined()
        expect('permissions' in parsed).toBe(false)
        expect('hostPermissions' in parsed).toBe(false)
        expect('accessPermissions' in parsed).toBe(false)
    })
})
