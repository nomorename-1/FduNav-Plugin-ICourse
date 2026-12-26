import type {
    BrowserOptions,
    ExternalRequest,
    IdentityProvider,
    MediaOpenOptions,
    PageContext,
    PluginLlmRequest,
    Result
} from '@fdunav/sdk'

async function unwrap<T>(result: Promise<Result<T>>): Promise<T> {
    const value = await result
    if (!value.ok) throw new Error(value.error)
    return value.data
}

export function createHostClient(ctx: PageContext) {
    return {
        storage: {
            get: <T, >(key: string) => unwrap(ctx.storage.get<T>(key)),
            set: (key: string, value: unknown) => unwrap(ctx.storage.set(key, value)),
            delete: (key: string) => unwrap(ctx.storage.delete(key)),
            keys: () => unwrap(ctx.storage.keys())
        },
        model: {
            status: () => unwrap(ctx.model.status()),
            complete: (input: PluginLlmRequest) => unwrap(ctx.model.complete(input)),
            cancel: (requestId: string) => unwrap(ctx.model.cancel(requestId)),
            stream: (input: PluginLlmRequest, onDelta: (text: string) => void) => unwrap(ctx.model.stream(input, onDelta))
        },
        sessions: {
            status: (provider: IdentityProvider) => unwrap(ctx.sessions.status(provider)),
            fetch: (input: ExternalRequest) => unwrap(ctx.sessions.fetch(input)),
            media: (input: MediaOpenOptions) => unwrap(ctx.sessions.media(input)),
            open: (options: BrowserOptions) => unwrap(ctx.sessions.open(options))
        },
        window: {
            saveFile: async (name: string, bytes: Uint8Array) => (await unwrap(ctx.window.saveFile(name, bytes))) !== null
        }
    }
}

export type HostClient = ReturnType<typeof createHostClient>
