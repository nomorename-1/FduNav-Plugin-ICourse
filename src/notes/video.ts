import {differenceHash, hammingBits, NEAR_DUPLICATE_HAMMING} from './ocr'

export interface VideoFrame {
    seconds: number
    dataUrl: string
}

export interface CaptureOptions {
    intervalSec: number
    width: number
    maxFrames: number
    onProgress?: (info: {index: number; count: number}) => void
    signal?: AbortSignal
}

export const BOARD_CROP_RATIO = 0.7

export interface BoardRegion {
    x: number
    y: number
    width: number
    height: number
}

export async function cropBoardFrame(dataUrl: string, region?: BoardRegion | null): Promise<string> {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error('帧图片解码失败'))
        img.src = dataUrl
    })
    const naturalWidth = image.naturalWidth
    const naturalHeight = image.naturalHeight
    let sx = 0
    let sy = 0
    let sw = naturalWidth
    let sh = Math.max(1, Math.round(naturalHeight * BOARD_CROP_RATIO))
    if (region) {
        const pad = 0.02
        const left = Math.max(0, region.x - pad)
        const top = Math.max(0, region.y - pad)
        const right = Math.min(1, region.x + region.width + pad)
        const bottom = Math.min(1, region.y + region.height + pad)
        sx = Math.round(left * naturalWidth)
        sy = Math.round(top * naturalHeight)
        sw = Math.max(1, Math.round((right - left) * naturalWidth))
        sh = Math.max(1, Math.round((bottom - top) * naturalHeight))
    }
    const canvas = document.createElement('canvas')
    canvas.width = sw
    canvas.height = sh
    const context = canvas.getContext('2d')
    if (!context) return dataUrl
    context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh)
    return canvas.toDataURL('image/jpeg', 0.85)
}

export function sampleTimes(duration: number, intervalSec: number, maxFrames: number): number[] {
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(intervalSec) || intervalSec <= 0 || maxFrames <= 0) return []
    const step = Math.max(0.5, intervalSec, duration / maxFrames)
    const times: number[] = []
    for (let t = Math.min(step / 2, duration / 2); t < duration && times.length < maxFrames; t += step) {
        times.push(Math.round(t * 10) / 10)
    }
    return times
}

function openVideo(src: string): Promise<HTMLVideoElement> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video')
        video.muted = true
        video.preload = 'auto'
        video.playsInline = true
        video.style.cssText = 'position:fixed;right:8px;bottom:8px;width:200px;z-index:9999;opacity:.9;border-radius:4px'
        video.src = src
        const timer = window.setTimeout(() => {
            cleanup()
            reject(new Error('视频加载超时'))
        }, 30000)
        const cleanup = () => {
            window.clearTimeout(timer)
            video.removeEventListener('loadedmetadata', onLoaded)
            video.removeEventListener('error', onError)
        }
        const onLoaded = () => {
            cleanup()
            document.body.appendChild(video)
            resolve(video)
        }
        const onError = () => {
            cleanup()
            reject(new Error('视频加载失败'))
        }
        video.addEventListener('loadedmetadata', onLoaded)
        video.addEventListener('error', onError)
    })
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const target = Math.min(Math.max(0, time), Math.max(0, (video.duration || 0) - 0.05))
        if (Math.abs(video.currentTime - target) < 0.01 && video.readyState >= 2) {
            resolve()
            return
        }
        let timer: number | undefined
        const cleanup = () => {
            window.clearTimeout(timer)
            video.removeEventListener('seeked', onSeeked)
            video.removeEventListener('error', onError)
        }
        const onSeeked = () => {
            cleanup()
            resolve()
        }
        const onError = () => {
            cleanup()
            reject(new Error('视频定位失败'))
        }
        timer = window.setTimeout(() => {
            cleanup()
            reject(new Error('视频定位超时'))
        }, 20000)
        video.addEventListener('seeked', onSeeked)
        video.addEventListener('error', onError)
        video.currentTime = target
    })
}

function frameCanvas(video: HTMLVideoElement, width: number): HTMLCanvasElement | null {
    if (!video.videoWidth || !video.videoHeight) return null
    const scale = Math.min(1, width / video.videoWidth)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    return canvas
}

export async function captureKeyframes(src: string, options: CaptureOptions): Promise<VideoFrame[]> {
    const video = await openVideo(src)
    try {
        video.pause()
        const times = sampleTimes(video.duration, options.intervalSec, options.maxFrames)
        const frames: VideoFrame[] = []
        let lastHash: bigint | null = null
        for (let index = 0; index < times.length; index++) {
            options.signal?.throwIfAborted()
            options.onProgress?.({index: index + 1, count: times.length})
            await seek(video, times[index])
            options.signal?.throwIfAborted()
            const canvas = frameCanvas(video, options.width)
            if (!canvas) continue
            const hash = differenceHash(canvas)
            if (hash !== null && lastHash !== null && hammingBits(hash, lastHash) <= NEAR_DUPLICATE_HAMMING) continue
            if (hash !== null) lastHash = hash
            frames.push({seconds: Math.round(times[index]), dataUrl: canvas.toDataURL('image/jpeg', 0.82)})
        }
        return frames
    } finally {
        video.pause()
        video.removeAttribute('src')
        video.remove()
    }
}