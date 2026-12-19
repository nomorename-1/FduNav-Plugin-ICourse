import type {CourseDetail, CourseListPage, IcourseCourse, IcourseLecture, PptSlide, SubInfo, SubVideo, TranscriptSegment} from './types'

type Rec = Record<string, unknown>

function isRec(value: unknown): value is Rec {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string {
    if (typeof value === 'string') return value
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    return ''
}

function codeOk(code: unknown): boolean {
    if (code === undefined || code === null) return true
    const numeric = Number(code)
    return numeric === 0 || numeric === 200
}

function envelope(value: unknown, what: string): Rec {
    if (!isRec(value)) throw new Error(`${what}返回了无法识别的数据`)
    if (!codeOk(value.code)) throw new Error(text(value.msg) || `${what}失败（${text(value.code)}）`)
    return value
}

export function parseCourseList(value: unknown): CourseListPage {
    const env = envelope(value, 'iCourse 课程列表')
    const data = env.data
    if (!isRec(data) || !Array.isArray(data.list)) throw new Error('iCourse 课程列表格式已变化')
    const list: IcourseCourse[] = []
    for (const raw of data.list) {
        if (!isRec(raw)) continue
        const id = text(raw.id ?? raw.course_id)
        if (!/^[1-9]\d*$/.test(id)) continue
        const title = text(raw.title ?? raw.course_title ?? raw.name).trim()
        if (!title) continue
        const teacher = text(raw.realname ?? raw.teacher ?? raw.lecturer_name).trim()
        const term = text(raw.term_name).trim()
        const department = text(raw.kkxy_name ?? raw.school_name ?? raw.dept_name).trim()
        list.push({
            id,
            title,
            teacher,
            ...(term ? {term} : {}),
            ...(department ? {department} : {})
        })
    }
    const total = Number(data.total)
    return {total: Number.isFinite(total) ? total : list.length, list}
}

const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})/

export function parseMyCourses(value: unknown): CourseListPage {
    if (!isRec(value)) throw new Error('iCourse 我的课程返回了无法识别的数据')
    const numericCode = Number(value.code)
    const numericStatus = Number(value.status)
    const ok = value.code === undefined || value.code === null || numericCode === 0 || numericCode === 200 ||
        numericCode === 1000 || numericStatus === 200
    if (!ok) throw new Error(text(value.msg ?? value.message) || `iCourse 我的课程失败（${text(value.code)}）`)
    const params = isRec(value.params) ? value.params : undefined
    const result = params && isRec(params.result) ? params.result : undefined
    const rows = result && Array.isArray(result.data) ? result.data : Array.isArray(value.data) ? value.data : undefined
    if (!rows) throw new Error('iCourse 我的课程格式已变化')
    const list: IcourseCourse[] = []
    for (const raw of rows) {
        if (!isRec(raw)) continue
        const id = text(raw.Id ?? raw.id ?? raw.course_id)
        if (!/^[1-9]\d*$/.test(id)) continue
        const title = text(raw.Title ?? raw.title ?? raw.course_title).trim()
        if (!title) continue
        const teacher = text(raw.Teacher ?? raw.teacher ?? raw.realname).trim()
        const term = text(raw.TermName ?? raw.term_name).trim()
        const department = text(raw.KkxyName ?? raw.department ?? raw.dept_name).trim()
        list.push({
            id,
            title,
            teacher,
            ...(term ? {term} : {}),
            ...(department ? {department} : {})
        })
    }
    const total = Number(result?.total ?? value.total)
    return {total: Number.isFinite(total) ? total : list.length, list}
}

export function parseCourseDetail(value: unknown): CourseDetail {
    const env = envelope(value, 'iCourse 课程详情')
    const data = isRec(env.data) ? env.data : env
    const teacher = text(data.realname ?? data.teacher).trim()
    const title = text(data.title).trim()
    const code = text(data.course_code).trim()
    const department = text(data.kkxy_name ?? data.structure_name).trim()
    const lectures: IcourseLecture[] = []
    const seen = new Set<string>()
    const tree = data.sub_list
    if (isRec(tree)) {
        for (const [year, months] of Object.entries(tree)) {
            if (!isRec(months)) continue
            for (const [month, days] of Object.entries(months)) {
                if (!isRec(days)) continue
                for (const [day, items] of Object.entries(days)) {
                    if (!Array.isArray(items)) continue
                    for (const raw of items) {
                        if (!isRec(raw)) continue
                        const id = text(raw.id ?? raw.sub_id)
                        if (!/^[1-9]\d*$/.test(id) || seen.has(id)) continue
                        seen.add(id)
                        const subTitle = text(raw.sub_title ?? raw.title ?? raw.name).trim()
                        const date = DATE_PREFIX.exec(subTitle)?.[1] ??
                            `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
                        const lecturer = text(raw.lecturer_name ?? raw.teacher_name).trim()
                        lectures.push({
                            id,
                            title: subTitle || date,
                            date,
                            ...(lecturer ? {lecturer} : {}),
                            playback: text(raw.playback_status ?? raw.status)
                        })
                    }
                }
            }
        }
    }
    lectures.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    return {
        title,
        teacher,
        ...(code ? {code} : {}),
        ...(department ? {department} : {}),
        lectures
    }
}

function numeric(value: unknown): number | undefined {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

export function parseSubInfo(value: unknown): SubInfo {
    if (!isRec(value)) throw new Error('iCourse 讲次信息格式无法识别')
    if (!codeOk(value.code)) return {open: false, reason: text(value.msg) || `iCourse 返回 ${text(value.code)}`}
    const data = isRec(value.data) ? value.data : undefined
    if (!data) return {open: true}
    const playurl = isRec(data.playurl) ? data.playurl : undefined
    let videoUrl: string | undefined
    if (playurl) {
        for (const key of Object.keys(playurl)) {
            if (key === 'now') continue
            const candidate = text(playurl[key])
            if (looksLikeUrl(candidate)) {
                videoUrl = candidate
                break
            }
        }
    }
    const videos: SubVideo[] = []
    if (isRec(data.video_list)) {
        for (const item of Object.values(data.video_list)) {
            if (!isRec(item)) continue
            const url = text(item.preview_url ?? item.temp_preivew_url)
            if (!looksLikeUrl(url)) continue
            const video: SubVideo = {url}
            const type = text(item.type)
            if (type) video.type = type
            const seconds = numeric(item.duration)
            if (seconds !== undefined) video.duration = seconds
            const thumb = text(item.thumb)
            if (looksLikeUrl(thumb)) video.thumb = thumb
            videos.push(video)
        }
    }
    const duration = numeric(data.duration)
    const isM3u8 = data.is_m3u8 === 'yes' || data.is_m3u8 === true
    return {
        open: !!videoUrl || videos.length > 0 || duration !== undefined,
        ...(duration !== undefined ? {duration} : {}),
        ...(videoUrl ? {videoUrl} : {}),
        ...(videos.length ? {videos} : {}),
        ...(isM3u8 ? {isM3u8} : {})
    }
}

export function parseTranscript(value: unknown): TranscriptSegment[] {
    const env = envelope(value, 'iCourse 文字稿')
    const list = Array.isArray(env.list) ? env.list : Array.isArray(env.data) ? env.data : []
    const out: TranscriptSegment[] = []
    for (const item of list) {
        if (!isRec(item)) continue
        let content: unknown = item.all_content
        if (typeof content === 'string') {
            try { content = JSON.parse(content) } catch { content = undefined }
        }
        if (!Array.isArray(content)) continue
        for (const raw of content) {
            let entry: unknown = raw
            if (typeof entry === 'string') {
                try { entry = JSON.parse(entry) } catch { continue }
            }
            if (!isRec(entry)) continue
            const body = text(entry.Text ?? entry.text ?? entry.content).trim()
            if (!body) continue
            const startValue = Number(entry.BeginSec ?? entry.begin ?? entry.start)
            const endValue = Number(entry.EndSec ?? entry.end ?? entry.finish)
            const start = Number.isFinite(startValue) ? startValue : 0
            const end = Number.isFinite(endValue) && endValue >= start ? endValue : start
            out.push({start, end, text: body})
        }
    }
    out.sort((a, b) => a.start - b.start)
    return out
}

const URL_KEYS = ['pptimgurl', 'ppt_img_url', 'pptImageUrl', 'image', 'img', 'imgurl', 'image_url', 'pic', 'url']
const TIME_KEYS = ['ppt_time', 'time', 'show_time', 'timeline', 'start_time', 'start']
const ORDER_KEYS = ['ppt_order', 'order', 'sort', 'index', 'seq']
const TEXT_KEYS = ['ppt_text', 'ocr_text', 'ocr', 'text', 'content', 'remark', 'description', 'title', 'sub_title']

function firstText(record: Rec, keys: string[]): string {
    for (const key of keys) {
        const value = record[key]
        if (typeof value === 'string' && value.trim()) return value.trim()
        if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    }
    return ''
}

function looksLikeUrl(value: string): boolean {
    return /^https?:\/\//i.test(value) || value.startsWith('//') ||
        (value.startsWith('/') && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(value))
}

function absoluteUrl(value: string): string {
    if (value.startsWith('//')) return 'https:' + value
    if (value.startsWith('/')) return new URL(value, 'https://icourse.fudan.edu.cn').href
    return value
}

function formatClock(totalSeconds: number): string {
    const seconds = Math.max(0, Math.floor(totalSeconds))
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    const s = seconds % 60
    const mm = String(m).padStart(2, '0')
    const ss = String(s).padStart(2, '0')
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export function parsePptIndex(value: unknown): PptSlide[] {
    if (!isRec(value)) throw new Error('iCourse 课件索引格式无法识别')
    if (!codeOk(value.code)) return []
    const slides: PptSlide[] = []
    const seen = new Set<string>()
    const push = (urlValue: string, orderValue: number, atValue: string, textValue: string, secondsValue?: number) => {
        if (!urlValue || !looksLikeUrl(urlValue)) return
        const imageUrl = absoluteUrl(urlValue)
        if (seen.has(imageUrl)) return
        seen.add(imageUrl)
        slides.push({
            order: Number.isFinite(orderValue) && orderValue > 0 ? orderValue : slides.length + 1,
            imageUrl,
            ...(atValue ? {at: atValue} : {}),
            ...(secondsValue !== undefined && Number.isFinite(secondsValue) ? {seconds: secondsValue} : {}),
            ...(textValue && !looksLikeUrl(textValue) ? {text: textValue} : {})
        })
    }
    const visit = (node: unknown, depth: number): void => {
        if (depth > 8 || node === null || node === undefined) return
        if (typeof node === 'string') {
            if (node.length > 1 && (node.startsWith('{') || node.startsWith('['))) {
                try { visit(JSON.parse(node), depth + 1) } catch { /* not JSON */ }
            }
            return
        }
        if (Array.isArray(node)) {
            for (const item of node) visit(item, depth + 1)
            return
        }
        if (!isRec(node)) return
        if (typeof node.content === 'string' && node.content.length > 1) {
            try {
                const inner = JSON.parse(node.content)
                if (isRec(inner) && typeof inner.pptimgurl === 'string') {
                    const rawSeconds = Number(node.created_sec)
                    const hasSeconds = node.created_sec !== undefined && Number.isFinite(rawSeconds)
                    const at = hasSeconds ? formatClock(rawSeconds) : firstText(node, ['create_time', ...TIME_KEYS])
                    push(inner.pptimgurl, Number(firstText(node, ORDER_KEYS) || firstText(inner, ORDER_KEYS)),
                        at, firstText(inner, TEXT_KEYS), hasSeconds ? rawSeconds : undefined)
                    return
                }
            } catch { /* not a slide wrapper */ }
        }
        const urlValue = firstText(node, URL_KEYS)
        if (urlValue && looksLikeUrl(urlValue)) {
            push(urlValue, Number(firstText(node, ORDER_KEYS)), firstText(node, TIME_KEYS), firstText(node, TEXT_KEYS))
            return
        }
        for (const child of Object.values(node)) visit(child, depth + 1)
    }
    visit(value, 0)
    slides.sort((a, b) => a.order - b.order)
    return slides
}
