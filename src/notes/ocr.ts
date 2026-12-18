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
    onSlideText?: (slide: PptSlide, text: string) => void
    signal?: AbortSignal
}


function ocrAsset(path: string): string {
    return new URL(path, window.location.href).href
}

export async function ocrSlides(slides: PptSlide[], options: OcrOptions): Promise<Record<string, string>> {
    const result: Record<string, string> = {}
    if (!slides.length) return result
    const worker = await createWorker('chi_sim', 1, {
        workerPath: ocrAsset('ocr/worker.min.js'),
        corePath: ocrAsset('ocr/core'),
        langPath: ocrAsset('ocr/lang'),
        workerBlobURL: false
    })
    try {
        for (let index = 0; index < slides.length; index++) {
            options.signal?.throwIfAborted()
            const slide = slides[index]
            options.onProgress?.({index, count: slides.length, done: false})
            const image = await options.loadImage(slide)
            options.signal?.throwIfAborted()
            let recognized
            try {
                recognized = await worker.recognize(image)
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error)
                throw new Error(`OCR 识别第 ${slide.order} 页失败：${message}`)
            }
            const text = cleanOcrText(recognized.data.text || '')
            if (text) result[slide.imageUrl] = text
            options.onSlideText?.(slide, text)
            options.onProgress?.({index: index + 1, count: slides.length, done: true})
        }
        return result
    } finally {
        await worker.terminate().catch(() => undefined)
    }
}
