import {describe, expect, it} from 'vitest'
import type {PageContext} from '@fdunav/sdk'
import {createHostClient} from '../src/host'

describe('createHostClient (API v2)', () => {
    it('unwraps successful context results', async () => {
        const saved: unknown[] = []
        const ctx = {
            storage: {
                get: async (key: string) => ({ok: true, data: key === 'settings' ? {quick: true} : null}),
                set: async (key: string, value: unknown) => {
                    saved.push([key, value])
                    return {ok: true, data: undefined}
                },
                delete: async () => ({ok: true, data: undefined}),
                keys: async () => ({ok: true, data: ['settings', 'note:1:2']})
            },
            model: {
                status: async () => ({ok: true, data: true}),
                complete: async () => ({ok: true, data: '回答'}),
                cancel: async () => ({ok: true, data: true}),
                stream: async (_input: unknown, onDelta: (text: string) => void) => {
                    onDelta('片')
                    onDelta('段')
                    return {ok: true, data: '片段'}
                }
            },
            sessions: {
                status: async () => ({ok: true, data: {signedIn: true, status: 'signed-in', account: 'u'}}),
                fetch: async () => ({ok: true, data: {status: 200, ok: true, headers: {}, body: 'text'}}),
                media: async () => ({ok: true, data: {src: 'https://media', expiresAt: 1}}),
                open: async () => ({ok: true, data: {sessionId: 's'}})
            },
            window: {
                saveFile: async () => ({ok: true, data: 'C:/note.md'})
            }
        } as unknown as PageContext
        const client = createHostClient(ctx)
        expect(await client.storage.get('settings')).toEqual({quick: true})
        expect(await client.storage.get('missing')).toBeNull()
        await client.storage.set('settings', {quick: false})
        expect(saved).toEqual([['settings', {quick: false}]])
        expect(await client.storage.keys()).toEqual(['settings', 'note:1:2'])
        expect(await client.model.status()).toBe(true)
        expect(await client.model.complete({requestId: 'r', messages: []})).toBe('回答')
        expect(await client.model.cancel('r')).toBe(true)
        let partial = ''
        expect(await client.model.stream({requestId: 'r', messages: []}, text => { partial += text })).toBe('片段')
        expect(partial).toBe('片段')
        expect(await client.sessions.status('fudan-uis')).toEqual({signedIn: true, status: 'signed-in', account: 'u'})
        expect((await client.sessions.fetch({url: 'https://icourse.fudan.edu.cn'})).status).toBe(200)
        expect((await client.sessions.media({url: 'https://icourse.fudan.edu.cn/a.mp4'})).src).toBe('https://media')
        expect(await client.sessions.open({url: 'https://icourse.fudan.edu.cn', allowedOrigins: ['https://icourse.fudan.edu.cn']})).toEqual({sessionId: 's'})
        expect(await client.window.saveFile('note.md', new Uint8Array([1]))).toBe(true)
    })

    it('turns failed results into errors and canceled saves into false', async () => {
        const ctx = {
            storage: {
                get: async () => ({ok: false, error: '存储不可用'})
            },
            model: {
                complete: async () => ({ok: false, error: '模型未启用'})
            },
            window: {
                saveFile: async () => ({ok: true, data: null})
            }
        } as unknown as PageContext
        const client = createHostClient(ctx)
        await expect(client.storage.get('settings')).rejects.toThrow('存储不可用')
        await expect(client.model.complete({requestId: 'r', messages: []})).rejects.toThrow('模型未启用')
        expect(await client.window.saveFile('note.md', new Uint8Array([1]))).toBe(false)
    })
})
