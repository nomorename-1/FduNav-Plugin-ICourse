import {createWorker} from 'tesseract.js'
import type {PptSlide} from '../api/types'
import {cleanOcrText} from './ocr-text'

export interface OcrProgress {
    index: number
    count: number
    done: boolean
}

export interface OcrOptions {
    loadImage: (slide: PptSlide) => Promise<string>
    onProgress?: (info: OcrProgress) => void
    onSlideText?: (slide: PptSlide, text: string, confidence?: number) => void
    onSkipped?: (slide: PptSlide, reason: string) => void
    signal?: AbortSignal
}

function ocrAsset(path: string): string {
    return new URL(path, window.location.href).href
}

export const NEAR_DUPLICATE_HAMMING = 3

export function differenceHash(canvas: HTMLCanvasElement): bigint | null {
    const context = canvas.getContext('2d')
    if (!context) return null
    const small = document.createElement('canvas')
    small.width = 9
    small.height = 8
    const smallContext = small.getContext('2d', {willReadFrequently: true})
    if (!smallContext) return null
    smallContext.drawImage(canvas, 0, 0, 9, 8)
    const data = smallContext.getImageData(0, 0, 9, 8).data
    let hash = 0n
    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            const i = (y * 9 + x) * 4
            const j = i + 4
            const left = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
            const right = data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114
            hash = (hash << 1n) | (left > right ? 1n : 0n)
        }
    }
    return hash
}

export function hammingBits(left: bigint, right: bigint): number {
    let value = left ^ right
    let count = 0
    while (value) {
        count += Number(value & 1n)
        value >>= 1n
    }
    return count
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error('课件图片解码失败'))
        image.src = dataUrl
    })
}

export function enhanceForOcr(image: HTMLImageElement): HTMLCanvasElement {
    const width = image.naturalWidth
    const scale = width < 1024 ? Math.min(2, 1280 / Math.max(1, width)) : 1
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d', {willReadFrequently: true})
    if (!context) return canvas
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const frame = context.getImageData(0, 0, canvas.width, canvas.height)
    const pixels = frame.data
    const contrast = 1.35
    const intercept = 128 * (1 - contrast)
    for (let index = 0; index < pixels.length; index += 4) {
        const gray = 0.299 * pixels[index] + 0.587 * pixels[index + 1] + 0.114 * pixels[index + 2]
        const value = Math.max(0, Math.min(255, gray * contrast + intercept))
        pixels[index] = value
        pixels[index + 1] = value
        pixels[index + 2] = value
    }
    context.putImageData(frame, 0, 0)
    return canvas
}

const OCR_WORKERS = 2

export async function ocrSlides(slides: PptSlide[], options: OcrOptions): Promise<Record<string, string>> {
    const result: Record<string, string> = {}
    if (!slides.length) return result
    const workerCount = Math.min(OCR_WORKERS, slides.length)
    const workers = await Promise.all(Array.from({length: workerCount}, () => createWorker('chi_sim', 1, {
        workerPath: ocrAsset('ocr/worker.min.js'),
        corePath: ocrAsset('ocr/core'),
        langPath: ocrAsset('ocr/lang'),
        workerBlobURL: false
    })))
    const seen = new Map<string, string>()
    const seenHashes: {hash: bigint; text: string}[] = []
    const total = slides.length
    let next = 0
    let completed = 0
    try {
        const runWorker = async (worker: Awaited<ReturnType<typeof createWorker>>) => {
            while (true) {
                const index = next++
                if (index >= total) return
                options.signal?.throwIfAborted()
                const slide = slides[index]
                const finish = () => {
                    completed++
                    options.onProgress?.({index: completed, count: total, done: true})
                }
                let image: string
                try {
                    image = await options.loadImage(slide)
                } catch (error) {
                    options.onSkipped?.(slide, error instanceof Error ? error.message : String(error))
                    finish()
                    continue
                }
                options.signal?.throwIfAborted()
                const cachedText = seen.get(image)
                if (cachedText !== undefined) {
                    if (cachedText) result[slide.imageUrl] = cachedText
                    options.onSlideText?.(slide, cachedText)
                    finish()
                    continue
                }
                const canvas = enhanceForOcr(await loadImageElement(image))
                options.signal?.throwIfAborted()
                const hash = differenceHash(canvas)
                if (hash !== null) {
                    const match = seenHashes.find(item => hammingBits(item.hash, hash) <= NEAR_DUPLICATE_HAMMING)
                    if (match) {
                        if (match.text) result[slide.imageUrl] = match.text
                        options.onSlideText?.(slide, match.text)
                        finish()
                        continue
                    }
                }
                let recognized
                try {
                    recognized = await worker.recognize(canvas)
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error)
                    options.onSkipped?.(slide, 'OCR 识别失败：' + message)
                    finish()
                    continue
                }
                const text = cleanOcrText(recognized.data.text || '')
                const confidence = typeof recognized.data.confidence === 'number' ? recognized.data.confidence : undefined
                seen.set(image, text)
                if (hash !== null) seenHashes.push({hash, text})
                if (text) result[slide.imageUrl] = text
                options.onSlideText?.(slide, text, confidence)
                finish()
            }
        }
        await Promise.all(workers.map(worker => runWorker(worker)))
        return result
    } finally {
        await Promise.all(workers.map(worker => worker.terminate().catch(() => undefined)))
    }
}
