import {useEffect, useMemo, useRef, useState} from 'react'
import type {PluginClient} from '@fdunav/sdk'
import {createIcourseApi, explainError, findTerms, ICOURSE_ORIGIN, livingroomUrl, type TermInfo} from './api/icourse'
import type {CourseDetail, IcourseCourse, IcourseLecture, PptSlide, SubInfo, TranscriptSegment} from './api/types'
import {runProbe, type ProbeStep} from './api/probe'
import {generateNotes, type NotePhase} from './notes/generate'
import {classifyCourse, type CourseFamily} from './notes/classify'
import {EN_SECTIONS, noteSections} from './notes/prompts'
import {readableRatio} from './notes/readability'
import {aggregateRelevance, RELEVANCE_BAND, RELEVANCE_THRESHOLD} from './notes/relevance'
import {repairTranscriptIfAbnormal} from './notes/transcript'
import {checkCoursewareSignals} from './notes/courseware'
import {needsBoardRecognition} from './notes/board'
import {clock, combineMaterial} from './notes/material'
import {ocrSlides} from './notes/ocr'
import {captureKeyframes, cropBoardFrame} from './notes/video'
import {detectBoardRegion, readFrameWithVision} from './notes/vision'
import {normalizeNoteMarkdown} from './notes/markdown'
import {QUICK_MAX_FRAMES, QUICK_MAX_OCR_SLIDES} from './notes/quick'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import {estimateRemaining, formatEta} from './notes/eta'
import {loadNote, loadOcr, loadSettings, loadVideoOcr, noteKey, normalizeVideoSettings, saveNote, saveOcr, saveSettings, saveVideoOcr, VIDEO_DEFAULTS, type Settings, type StoredNote, type VideoSettings} from './store'

type DetailTab = 'transcript' | 'ppt' | 'note'

const noop = (..._args: unknown[]) => {}

function guardedSetter<T>(setter: (value: T) => void, allowed: () => boolean): (value: T) => void {
    return (value: T) => {
        if (allowed()) setter(value)
    }
}

function guardedCall<A extends unknown[]>(fn: (...args: A) => void, allowed: () => boolean): (...args: A) => void {
    return (...args: A) => {
        if (allowed()) fn(...args)
    }
}

interface NoteQueueTask {
    id: string
    courseId: string
    lectureId: string
    course: IcourseCourse
    lecture: IcourseLecture
    detail: CourseDetail | null
    status: 'queued' | 'running'
}

interface TaskDef {
    key: string
    title: string
    weight: number
}

interface TaskState {
    index: number
    total: number
    key: string
    title: string
    percent: number
    detail: string
    next: string
    weight: number
    doneWeight: number
    totalWeight: number
}

const MAX_SLIDE_IMAGES = 60
const MAX_OCR_SLIDES = 200

let saveCounter = 0

function nextSaveRequestId(): string {
    return `icn-save-${Date.now().toString(36)}-${(++saveCounter).toString(36)}`
}

export function markdownFileName(title: string): string {
    let name = title
        .replace(/[<>:"\\/|?*\p{Cc}\p{Cf}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[. ]+/, '')
        .replace(/[. ]+$/, '')
    name = Array.from(name).slice(0, 80).join('').replace(/[. ]+$/, '')
    if (!name) name = '课堂笔记'
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `_${name}`
    return `${name}.md`
}

function sampleSlides(slides: PptSlide[], limit: number): PptSlide[] {
    if (slides.length <= limit) return slides
    const step = slides.length / limit
    const out: PptSlide[] = []
    for (let index = 0; index < limit; index++) out.push(slides[Math.floor(index * step)])
    return out
}

export default function App({client}: {client: PluginClient}) {
    const api = useMemo(() => createIcourseApi(client), [client])
    const [mode, setMode] = useState<'mine' | 'search'>('mine')
    const [settings, setSettings] = useState<Settings>({})
    const [terms, setTerms] = useState<TermInfo[] | null>(null)
    const [term, setTerm] = useState('')
    const [termsBusy, setTermsBusy] = useState(false)
    const [courses, setCourses] = useState<IcourseCourse[]>([])
    const [coursesBusy, setCoursesBusy] = useState(false)
    const [coursesError, setCoursesError] = useState('')
    const [filter, setFilter] = useState('')
    const [course, setCourse] = useState<IcourseCourse | null>(null)
    const [detail, setDetail] = useState<CourseDetail | null>(null)
    const [detailBusy, setDetailBusy] = useState(false)
    const [detailError, setDetailError] = useState('')
    const [lecture, setLecture] = useState<IcourseLecture | null>(null)
    const [subInfo, setSubInfo] = useState<SubInfo | null>(null)
    const [detailTab, setDetailTab] = useState<DetailTab>('note')
    const [transcript, setTranscript] = useState<TranscriptSegment[] | null>(null)
    const [transcriptBusy, setTranscriptBusy] = useState(false)
    const [transcriptError, setTranscriptError] = useState('')
    const [showAllTranscript, setShowAllTranscript] = useState(false)
    const [slides, setSlides] = useState<PptSlide[] | null>(null)
    const [pptBusy, setPptBusy] = useState(false)
    const [pptError, setPptError] = useState('')
    const [slideImages, setSlideImages] = useState<Record<string, string>>({})
    const [slideImageNote, setSlideImageNote] = useState('')
    const [note, setNote] = useState<StoredNote | null>(null)
    const [draft, setDraft] = useState('')
    const [dirty, setDirty] = useState(false)
    const [noteMessage, setNoteMessage] = useState('')
    const [generating, setGenerating] = useState(false)
    const [task, setTask] = useState<TaskState | null>(null)
    const [outlines, setOutlines] = useState<string[]>([])
    const [queue, setQueue] = useState<NoteQueueTask[]>([])
    const [queueRunning, setQueueRunning] = useState(false)
    const [queueOpen, setQueueOpen] = useState(false)
    const [generatedNotes, setGeneratedNotes] = useState<Record<string, boolean>>({})
    const [ocrText, setOcrText] = useState<Record<string, string>>({})
    const [ocrComplete, setOcrComplete] = useState(false)
    const [elapsed, setElapsed] = useState(0)
    const [eta, setEta] = useState<number | null>(null)
    const [noteView, setNoteView] = useState<'preview' | 'edit'>('preview')
    const [generateError, setGenerateError] = useState('')
    const [openError, setOpenError] = useState('')
    const [settingsOpen, setSettingsOpen] = useState(false)
    const [sectionsOpen, setSectionsOpen] = useState(false)
    const [diagnoseOpen, setDiagnoseOpen] = useState(false)
    const [sectionDraft, setSectionDraft] = useState<{zh: string[]; en: string[]}>({zh: [], en: []})
    const [downloadBusy, setDownloadBusy] = useState(false)
    const [videoDraft, setVideoDraft] = useState<VideoSettings>(VIDEO_DEFAULTS)
    const abortRef = useRef<AbortController | null>(null)
    const partialRef = useRef('')
    const queueRef = useRef<TaskDef[]>([])
    const noteQueueRef = useRef<NoteQueueTask[]>([])
    const queueRunningRef = useRef(false)
    const taskControllersRef = useRef(new Map<string, AbortController>())
    const courseIdRef = useRef<string | undefined>(undefined)
    const lectureIdRef = useRef<string | undefined>(undefined)
    const generateRef = useRef<((target?: {course: IcourseCourse; lecture: IcourseLecture; detail?: CourseDetail | null; controller?: AbortController}) => Promise<void>) | null>(null)
    const taskKeyRef = useRef('')
    const taskPercentRef = useRef(0)
    const taskSnapshotRef = useRef<TaskState | null>(null)
    const partialTimer = useRef<number | null>(null)
    const mounted = useRef(true)
    const settingsRef = useRef<Settings>({})

    useEffect(() => {
        mounted.current = true
        void (async () => {
            try {
                const loaded = await loadSettings(client)
                if (!mounted.current) return
                settingsRef.current = loaded
                setSettings(loaded)
                void loadMyCourses(loaded)
            } catch (error) {
                if (mounted.current) setCoursesError(explainError(error))
            }
        })()
        return () => {
            mounted.current = false
            abortRef.current?.abort()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [client])

    function persist(patch: Settings) {
        const next = {...settingsRef.current, ...patch}
        settingsRef.current = next
        setSettings(next)
        void saveSettings(client, next).catch(() => undefined)
    }

    function buildTaskState(key: string): TaskState {
        const list = queueRef.current
        let position = list.findIndex(item => item.key === key)
        if (position < 0) {
            list.push({key, title: key, weight: 1})
            position = list.length - 1
        }
        taskKeyRef.current = key
        taskPercentRef.current = 0
        const totalWeight = list.reduce((sum, item) => sum + item.weight, 0)
        const doneWeight = list.slice(0, position).reduce((sum, item) => sum + item.weight, 0)
        return {
            index: position + 1, total: list.length, key, title: list[position].title, percent: 0, detail: '',
            next: list[position + 1]?.title ?? '', weight: list[position].weight, doneWeight, totalWeight
        }
    }

    function enterTask(key: string) {
        const snapshot = buildTaskState(key)
        taskSnapshotRef.current = snapshot
        setTask(snapshot)
    }

    function ensureTask(key: string) {
        if (taskKeyRef.current !== key) enterTask(key)
    }

    function reportTask(percent: number, detail = '') {
        const next = Math.max(taskPercentRef.current, Math.min(100, percent))
        taskPercentRef.current = next
        if (taskSnapshotRef.current) taskSnapshotRef.current = {...taskSnapshotRef.current, percent: next, detail}
        setTask(prev => prev ? {...prev, percent: next, detail} : prev)
    }

    function reportTaskSilent(percent: number, detail = '') {
        const next = Math.max(taskPercentRef.current, Math.min(100, percent))
        taskPercentRef.current = next
        if (taskSnapshotRef.current) taskSnapshotRef.current = {...taskSnapshotRef.current, percent: next, detail}
    }

    async function settleTask() {
        reportTask(100)
        await new Promise(resolve => window.setTimeout(resolve, 140))
    }

    async function loadMyCourses(base: Settings = settings) {
        setCoursesBusy(true)
        setCoursesError('')
        setMode('mine')
        try {
            const page = await api.myCourses({perPage: 50})
            if (!mounted.current) return
            setCourses(page.list)
            if (base.lastCourseId) {
                const previous = page.list.find(item => item.id === base.lastCourseId)
                if (previous) openCourse(previous)
            }
        } catch (error) {
            if (mounted.current) setCoursesError(explainError(error))
        } finally {
            if (mounted.current) setCoursesBusy(false)
        }
    }

    async function ensureTerms() {
        if (terms || termsBusy) return
        setTermsBusy(true)
        try {
            const found = await findTerms(api)
            if (!mounted.current) return
            setTerms(found)
            if (found.length) setTerm(found[0].term)
            else setCoursesError('没有在 iCourse 上找到可搜索的学期')
        } catch (error) {
            if (mounted.current) setCoursesError(explainError(error))
        } finally {
            if (mounted.current) setTermsBusy(false)
        }
    }

    async function runSearch() {
        setCoursesBusy(true)
        setCoursesError('')
        try {
            let currentTerm = term
            if (!currentTerm) {
                const found = terms ?? await findTerms(api)
                if (!terms) setTerms(found)
                currentTerm = found[0]?.term ?? ''
                if (currentTerm) setTerm(currentTerm)
            }
            if (!currentTerm) {
                setCoursesError('没有找到可搜索的学期')
                return
            }
            const page = await api.courseList(currentTerm, {perPage: 50, title: filter.trim() || undefined})
            if (!mounted.current) return
            setCourses(page.list)
            if (!page.list.length) setCoursesError('没有搜索到匹配的课程')
        } catch (error) {
            if (mounted.current) setCoursesError(explainError(error))
        } finally {
            if (mounted.current) setCoursesBusy(false)
        }
    }

    function switchMode(next: 'mine' | 'search') {
        setMode(next)
        setCoursesError('')
        if (next === 'mine') void loadMyCourses()
        else void ensureTerms()
    }

    function confirmDiscard(): boolean {
        return !dirty || window.confirm('当前笔记有未保存的修改，切换会丢失，继续吗？')
    }

    function openCourse(target: IcourseCourse) {
        if (!confirmDiscard()) return
        setCourse(target)
        setLecture(null)
        setDetail(null)
        setDetailError('')
        setTranscript(null)
        setSlides(null)
        setSlideImages({})
        setSlideImageNote('')
        setOcrText({})
        setOcrComplete(false)
        setOutlines([])
        setTask(null)
        setEta(null)
        setNote(null)
        setDraft('')
        setDirty(false)
        setNoteMessage('')
        setGenerateError('')
        setOpenError('')
        persist({lastCourseId: target.id})
        setDetailBusy(true)
        void (async () => {
            try {
                const loaded = await api.courseDetail(target.id)
                if (mounted.current) setDetail(loaded)
                void refreshGeneratedNotes(target.id)
            } catch (error) {
                if (mounted.current) setDetailError(explainError(error))
            } finally {
                if (mounted.current) setDetailBusy(false)
            }
        })()
    }

    function openLecture(target: IcourseLecture) {
        if (!confirmDiscard()) return
        setLecture(target)
        setSubInfo(null)
        setDetailTab('note')
        setTranscript(null)
        setTranscriptError('')
        setShowAllTranscript(false)
        setSlides(null)
        setPptError('')
        setSlideImages({})
        setSlideImageNote('')
        setNote(null)
        setDraft('')
        setDirty(false)
        setNoteMessage('')
        setGenerateError('')
        setTask(null)
        if (noteQueueRef.current.some(item => item.courseId === course?.id && item.lectureId === target.id && item.status === 'running') && taskSnapshotRef.current) setTask(taskSnapshotRef.current)
        setOutlines([])
        setOcrText({})
        setOcrComplete(false)
        setEta(null)
        setNoteView('preview')
        setOpenError('')
        persist({lastLectureId: target.id})
        void loadTranscript(target.id)
        if (course) {
            void loadStoredNote(course.id, target.id)
            void api.subInfo(course.id, target.id).then(info => {
                if (mounted.current) setSubInfo(info)
            }).catch(() => undefined)
        }
    }

    async function loadTranscript(id: string) {
        setTranscriptBusy(true)
        setTranscriptError('')
        try {
            const data = await api.transcript(id)
            if (mounted.current) setTranscript(data)
        } catch (error) {
            if (mounted.current) setTranscriptError(explainError(error))
        } finally {
            if (mounted.current) setTranscriptBusy(false)
        }
    }

    async function loadStoredNote(courseId: string, lectureId: string) {
        try {
            const stored = await loadNote(client, courseId, lectureId, settingsRef.current.quick === true)
            if (!mounted.current) return
            setNote(stored)
            setDraft(stored?.markdown ?? '')
            setDirty(false)
        } catch {
            /* storage read failure is reported when saving */
        }
    }

    async function loadSlides() {
        if (!course || !lecture) return
        setPptBusy(true)
        setPptError('')
        try {
            const data = await api.pptIndex(course.id, lecture.id)
            if (mounted.current) setSlides(data)
        } catch (error) {
            if (mounted.current) setPptError(explainError(error))
        } finally {
            if (mounted.current) setPptBusy(false)
        }
    }

    async function loadSlideImages() {
        if (!slides || !slides.length) return
        setSlideImageNote('')
        const targets = slides.slice(0, MAX_SLIDE_IMAGES).filter(slide => !slideImages[slide.imageUrl])
        let failed = 0
        for (let index = 0; index < targets.length; index += 3) {
            const batch = targets.slice(index, index + 3)
            const results = await Promise.all(batch.map(async slide => {
                try {
                    return {url: slide.imageUrl, data: await api.slideImageData(slide.imageUrl)}
                } catch {
                    failed++
                    return {url: slide.imageUrl, data: ''}
                }
            }))
            if (!mounted.current) return
            setSlideImages(prev => {
                const next = {...prev}
                for (const result of results) if (result.data) next[result.url] = result.data
                return next
            })
        }
        if (mounted.current) {
            const total = slides.length
            const parts: string[] = []
            if (failed) parts.push(`${failed} 张图片加载失败`)
            if (total > MAX_SLIDE_IMAGES) parts.push(`只加载前 ${MAX_SLIDE_IMAGES} 张（共 ${total} 张）`)
            setSlideImageNote(parts.join('；'))
        }
    }

    async function generate(target?: {course: IcourseCourse; lecture: IcourseLecture; detail?: CourseDetail | null; controller?: AbortController}) {
        const gCourse = target?.course ?? course
        const gLecture = target?.lecture ?? lecture
        const gDetail = target?.detail ?? detail
        const uiAllow = () => target === undefined || (!!gCourse && !!gLecture && courseIdRef.current === gCourse.id && lectureIdRef.current === gLecture.id)
        const uiSetDirty = guardedSetter(setDirty, uiAllow)
        const uiSetDraft = guardedSetter(setDraft, uiAllow)
        const uiSetElapsed = guardedSetter(setElapsed, uiAllow)
        const uiSetEta = guardedSetter(setEta, uiAllow)
        const uiSetGenerateError = guardedSetter(setGenerateError, uiAllow)
        const uiSetGenerating = guardedSetter(setGenerating, uiAllow)
        const uiSetNote = guardedSetter(setNote, uiAllow)
        const uiSetNoteMessage = guardedSetter(setNoteMessage, uiAllow)
        const uiSetNoteView = guardedSetter(setNoteView, uiAllow)
        const uiSetOcrComplete = guardedSetter(setOcrComplete, uiAllow)
        const uiSetOcrText = guardedSetter(setOcrText, uiAllow)
        const uiSetOutlines = guardedSetter(setOutlines, uiAllow)
        const uiSetSlideImages = guardedSetter(setSlideImages, uiAllow)
        const uiSetSlides = guardedSetter(setSlides, uiAllow)
        const uiSetSubInfo = guardedSetter(setSubInfo, uiAllow)
        const uiSetTask = guardedSetter(setTask, uiAllow)
        const uiSetTranscript = guardedSetter(setTranscript, uiAllow)
        const uiEnterTask = (key: string) => {
            const snapshot = buildTaskState(key)
            taskSnapshotRef.current = snapshot
            if (uiAllow()) setTask(snapshot)
        }
        const uiEnsureTask = (key: string) => {
            if (taskKeyRef.current !== key) uiEnterTask(key)
        }
        const uiReportTask = (percent: number, detail = '') => {
            if (uiAllow()) reportTask(percent, detail)
            else reportTaskSilent(percent, detail)
        }
        const uiSettleTask = async () => {
            if (uiAllow()) await settleTask()
            else reportTaskSilent(100)
        }
        if (!gCourse || !gLecture) return
        const courseTitle = gDetail?.title ?? gCourse.title
        uiSetGenerating(true)
        uiSetGenerateError('')
        uiSetNoteMessage('')
        uiSetOutlines([])
        const videoSettings = normalizeVideoSettings(settingsRef.current.video)
        const quick = settingsRef.current.quick === true
        const videoCapable = typeof client.media?.open === 'function'
        queueRef.current = [
            {key: 'prepare', title: '读取素材', weight: 1},
            ...(videoCapable ? [{key: 'capture', title: '取关键帧', weight: 8}] : []),
            {key: 'recognize', title: '识别文字', weight: 50},
            {key: 'draft', title: '提炼要点', weight: 30},
            {key: 'merge', title: '合并提纲', weight: 3},
            {key: 'final', title: '生成最终笔记', weight: 18}
        ]
        uiEnterTask('prepare')
        uiReportTask(10)
        uiSetElapsed(0)
        const startedAt = Date.now()
        const mark = () => {
            if (mounted.current) uiSetElapsed(Math.floor((Date.now() - startedAt) / 1000))
        }
        const controller = target?.controller ?? new AbortController()
        if (uiAllow()) abortRef.current = controller
        let phase: NotePhase = 'map'
        try {
            let slideList = uiAllow() ? slides : null
            if (slideList === null) {
                try {
                    slideList = await api.pptIndex(gCourse.id, gLecture.id)
                    if (mounted.current) uiSetSlides(slideList)
                } catch {
                    slideList = []
                }
            }
            let transcriptList = uiAllow() ? transcript : null
            if (transcriptList === null) {
                try {
                    transcriptList = await api.transcript(gLecture.id)
                    if (mounted.current) uiSetTranscript(transcriptList)
                } catch {
                    transcriptList = []
                }
            }

            await uiSettleTask()
            let slideOcrCache: Record<string, string> | null = null
            let ocrMsPerSlide: number | null = null
            let skippedSlides = 0
            let material: ReturnType<typeof combineMaterial> = null
            let slideOcrRejected = false
            const transcriptText = transcriptList.map(segment => segment.text).join(' ')
            const transcriptSegments: TranscriptSegment[] = transcriptList
            const classification = classifyCourse({
                title: courseTitle,
                college: gDetail?.department ?? gCourse.department,
                code: gDetail?.code
            })
            let transcriptRepaired = false
            let transcriptRepairFailed = false
            const usableTranscript = async (visualTexts: string[]): Promise<TranscriptSegment[]> => {
                if (!transcriptSegments.length) return transcriptSegments
                uiReportTask(0, '检查文字稿转写质量…')
                const visual = visualTexts.filter(text => text.trim())
                const result = await repairTranscriptIfAbnormal(client.llm, transcriptSegments, visual, gLecture.title, classification, controller.signal)
                if (result.repaired) transcriptRepaired = true
                if (result.failed) transcriptRepairFailed = true
                return result.segments
            }
            const judgeRelevance = async (texts: string[]): Promise<boolean> => {
                const ocrSample = texts.filter(Boolean).slice(0, 6).map(text => text.slice(0, 600)).join('\n---\n')
                const requestId = `icr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
                try {
                    const answer = await client.llm.complete({
                        requestId,
                        messages: [
                            {role: 'system', content: '你是教学资料审核助手，只回答「是」或「否」。'},
                            {role: 'user', content: `课程名称：${courseTitle}\n\n下面是一段课堂文字稿节选：\n${transcriptText.slice(0, 2000)}\n\n下面是从课堂课件截图 OCR 出来的文字节选：\n${ocrSample}\n\n这些 OCR 文字是否是该课程的课件或板书内容（同一门课、同一主题）？如果是浏览器网页、教学平台说明、评教/通知/签到/其他课程内容等，请回答「否」。只回答「是」或「否」。`}
                        ]
                    })
                    return (answer ?? '').trim().startsWith('是')
                } catch {
                    return false
                }
            }
            const slideOcrAcceptableDeep = async (texts: string[], full: boolean): Promise<boolean> => {
                if (!texts.length) return false
                if (readableRatio(texts) < 0.5) return false
                if (!checkCoursewareSignals({texts, title: courseTitle, full}).pass) return false
                const threshold = settingsRef.current.video?.relevance ?? RELEVANCE_THRESHOLD
                const relevance = aggregateRelevance(texts, transcriptText)
                if (relevance >= threshold + RELEVANCE_BAND) return true
                if (relevance < threshold - RELEVANCE_BAND) return false
                return await judgeRelevance(texts)
            }
            const runSlideVision = async (list: PptSlide[]): Promise<PptSlide[]> => {
                if (!list.length) return []
                uiEnterTask('recognize')
                const results: Record<string, string> = {}
                const total = list.length
                const visionStart = Date.now()
                let nextIndex = 0
                let finished = 0
                const worker = async () => {
                    while (true) {
                        const index = nextIndex++
                        if (index >= total) return
                        controller.signal.throwIfAborted()
                        const slide = list[index]
                        let data: string
                        try {
                            data = slideImages[slide.imageUrl] ?? await api.slideImageData(slide.imageUrl)
                            if (mounted.current) uiSetSlideImages(prev => ({...prev, [slide.imageUrl]: data}))
                        } catch {
                            finished++
                            continue
                        }
                        const context = `第 ${slide.order} 页课件截图。请转写图中的文字与公式（LaTeX）；看不清标疑似，没有文字就输出「无」。`
                        const text = await readFrameWithVision(client, data, context, controller.signal)
                        results[slide.imageUrl] = text
                        finished++
                        if (mounted.current) {
                            mark()
                            uiSetEta(estimateRemaining((Date.now() - visionStart) / Math.max(1, finished), finished, total))
                            uiReportTask(finished / Math.max(1, total) * 100, `截图视觉 · ${finished}/${total} 页`)
                        }
                    }
                }
                await Promise.all(Array.from({length: Math.min(4, total)}, () => worker()))
                return list.map(slide => ({...slide, text: results[slide.imageUrl] ?? slide.text ?? ''}))
            }

            const prepareSlideOcr = async (): Promise<Record<string, string>> => {
                if (slideOcrCache) return slideOcrCache
                let ocrTexts = uiAllow() ? ocrText : {}
                let ocrDone = uiAllow() ? ocrComplete : false
                if (slideList.length > 0 && Object.keys(ocrTexts).length === 0) {
                    const stored = await loadOcr(client, gCourse.id, gLecture.id)
                    if (stored) {
                        const mapped: Record<string, string> = {}
                        for (const slide of slideList) {
                            const value = stored[String(slide.order)]
                            if (typeof value === 'string') mapped[slide.imageUrl] = value
                        }
                        if (Object.keys(mapped).length > 0) {
                            ocrTexts = mapped
                            if (mounted.current) uiSetOcrText(mapped)
                            ocrDone = slideList.every(slide => Object.hasOwn(mapped, slide.imageUrl))
                        }
                    }
                }
                const hasSlideText = slideList.some(slide => (slide.text ?? '').trim().length > 0)
                if (slideList.length > 0 && !hasSlideText && !ocrDone) {
                    const chosen = sampleSlides(slideList, quick ? QUICK_MAX_OCR_SLIDES : MAX_OCR_SLIDES)
                    const pending = chosen.filter(slide => !Object.hasOwn(ocrTexts, slide.imageUrl))
                    const total = chosen.length
                    const offset = total - pending.length
                    const sampled = chosen.length < slideList.length
                    const sampleNote = sampled ? ` · 已从 ${slideList.length} 页均匀抽样` : ''
                    const localOcr: Record<string, string> = {...ocrTexts}
                    let ocrStart = Date.now()
                    const runBatch = async (batch: PptSlide[], doneBefore: number) => {
                        await ocrSlides(batch, {
                            signal: controller.signal,
                            loadImage: async slide => {
                                const cached = slideImages[slide.imageUrl]
                                if (cached) return cached
                                try {
                                    const data = await api.slideImageData(slide.imageUrl)
                                    if (mounted.current) uiSetSlideImages(prev => ({...prev, [slide.imageUrl]: data}))
                                    return data
                                } catch (error) {
                                    throw new Error(`读取课件第 ${slide.order} 页图片失败：${explainError(error)}`)
                                }
                            },
                            onProgress: info => {
                                if (!mounted.current) return
                                mark()
                                const fresh = doneBefore + (info.done ? info.index : Math.max(0, info.index - 1))
                                const done = offset + fresh
                                uiReportTask(done / Math.max(1, total) * 100, `OCR · ${Math.min(total, offset + doneBefore + info.index)}/${total} 页${sampleNote}`)
                                if (fresh > 0) {
                                    ocrMsPerSlide = (Date.now() - ocrStart) / fresh
                                    uiSetEta(estimateRemaining(ocrMsPerSlide, done, total))
                                }
                            },
                            onSlideText: (slide, text) => {
                                localOcr[slide.imageUrl] = text
                                if (!mounted.current) return
                                uiSetOcrText(prev => ({...prev, [slide.imageUrl]: text}))
                            },
                            onSkipped: () => {
                                skippedSlides++
                            }
                        })
                    }
                    if (pending.length > 0) {
                        uiEnsureTask('recognize')
                        ocrStart = Date.now()
                        uiSetEta(total * (settingsRef.current.lastOcrMsPerSlide ?? 3500))
                        const earlySample = 10
                        let processed = 0
                        if (pending.length > earlySample) {
                            await runBatch(pending.slice(0, earlySample), 0)
                            processed = earlySample
                            const sampleTexts = chosen.slice(0, Math.min(chosen.length, offset + earlySample)).map(slide => localOcr[slide.imageUrl] ?? '')
                            if (!(await slideOcrAcceptableDeep(sampleTexts, false))) slideOcrRejected = true
                        }
                        if (!slideOcrRejected) {
                            await runBatch(pending.slice(processed), processed)
                        }
                    }
                    if (!slideOcrRejected) {
                        await uiSettleTask()
                        ocrTexts = localOcr
                        if (mounted.current) uiSetOcrComplete(true)
                        const byOrder: Record<string, string> = {}
                        for (const slide of chosen) {
                            const value = ocrTexts[slide.imageUrl]
                            if (typeof value === 'string') byOrder[String(slide.order)] = value
                        }
                        void saveOcr(client, gCourse.id, gLecture.id, byOrder).catch(() => undefined)
                    } else {
                        ocrTexts = localOcr
                    }
                }
                slideOcrCache = ocrTexts
                return ocrTexts
            }
            let pptNote = ''
            let pptSlides: PptSlide[] = []
            if (slideList.length > 0) {
                uiEnterTask('recognize')
                const ocrTexts = await prepareSlideOcr()
                const selected = quick ? sampleSlides(slideList, QUICK_MAX_OCR_SLIDES) : slideList
                const ocrPptSlides = selected.map(slide => ({...slide, text: ocrTexts[slide.imageUrl] ?? slide.text ?? ''}))
                const slideTexts = slideList.map(slide => ocrTexts[slide.imageUrl] ?? slide.text ?? '')
                const pptOcrOk = !slideOcrRejected && await slideOcrAcceptableDeep(slideTexts, true)
                if (pptOcrOk) {
                    pptSlides = ocrPptSlides
                } else {
                    const visionList = sampleSlides(slideList, quick ? 20 : 60)
                    try {
                        const visionSlides = await runSlideVision(visionList)
                        if (visionSlides.some(slide => (slide.text ?? '').trim())) {
                            pptSlides = visionSlides
                            pptNote = '课件截图 OCR 效果差，已改用视觉模型识别截图'
                        } else {
                            pptSlides = ocrPptSlides
                            pptNote = '课件截图视觉识别没有文字，已保留课件 OCR 文本'
                        }
                    } catch (error) {
                        if (controller.signal.aborted) throw error
                        pptSlides = ocrPptSlides
                        pptNote = `课件截图视觉识别失败，已回退课件 OCR 文本：${explainError(error)}`
                    }
                }
            }
            const needBoard = videoCapable && needsBoardRecognition({
                boardMode: videoSettings.boardMode,
                slideCount: slideList.length,
                pptTexts: pptSlides.map(slide => slide.text ?? ''),
                transcriptText,
                threshold: videoSettings.relevance
            })
            if (!videoCapable) uiEnterTask('recognize')
            let videoSlides: PptSlide[] | null = null
            let videoNote = ''
            if (needBoard) {
                uiEnterTask('capture')
                try {
                    let info = uiAllow() ? subInfo : null
                    if (!info) {
                        info = await api.subInfo(gCourse.id, gLecture.id)
                        if (mounted.current) uiSetSubInfo(info)
                    }
                    const videoUrl = info.videoUrl
                    if (!videoUrl) throw new Error('该讲次没有可用的视频地址')
                    const videoMode = 'vision'
                    const cached = await loadVideoOcr(client, gCourse.id, gLecture.id, videoUrl, videoMode)
                    if (cached && Object.keys(cached).length > 0) {
                        videoSlides = Object.entries(cached).map(([key, text], index) => {
                            const seconds = Number(key)
                            return {
                                order: index + 1, seconds, at: clock(seconds), imageUrl: 'video:' + key,
                                text, label: '视频帧'
                            }
                        })
                        videoNote = ''
                    } else {
                        if (mounted.current) uiReportTask(2, '打开视频…')
                        const opened = await client.media.open({url: videoUrl, auth: 'fudan-uis'})
                        if (mounted.current) uiReportTask(5)
                        const captureStart = Date.now()
                        const frames = await captureKeyframes(opened.src, {
                            intervalSec: videoSettings.intervalSec,
                            width: videoSettings.width,
                            maxFrames: quick ? Math.min(videoSettings.maxFrames, QUICK_MAX_FRAMES) : videoSettings.maxFrames,
                            signal: controller.signal,
                            onProgress: info2 => {
                                if (!mounted.current) return
                                mark()
                                const done = Math.max(0, info2.index - 1)
                                if (done > 0) uiSetEta(estimateRemaining((Date.now() - captureStart) / done, done, info2.count))
                                uiReportTask(done / Math.max(1, info2.count) * 100, `第 ${info2.index}/${info2.count} 个采样点`)
                            }
                        })
                        if (!frames.length) throw new Error('没有取到关键帧')
                        const pseudo: PptSlide[] = frames.map((frame, index) => ({
                            order: index + 1, seconds: frame.seconds, at: clock(frame.seconds), imageUrl: frame.dataUrl,
                            label: '视频帧'
                        }))
                        await uiSettleTask()
                        uiEnterTask('recognize')
                        const texts: Record<string, string> = {}
                        const visionStart = Date.now()
                        let finished = 0
                        if (mounted.current) uiReportTask(0, '框选黑板范围…')
                        const boardRegion = await detectBoardRegion(client, pseudo[0].imageUrl, controller.signal).catch(() => null)
                        const workerCount = Math.min(4, Math.max(1, pseudo.length))
                        const perWorker = Math.ceil(pseudo.length / workerCount)
                        const worker = async (workerIndex: number) => {
                            const start = workerIndex * perWorker
                            const end = Math.min(pseudo.length, start + perWorker)
                            for (let index = start; index < end; index++) {
                                controller.signal.throwIfAborted()
                                const slide = pseudo[index]
                                const seconds = slide.seconds ?? 0
                                const previous = index > start ? texts[String(pseudo[index - 1].seconds ?? 0)] : ''
                                const context = previous
                                    ? `第 ${index + 1}/${pseudo.length} 帧（时间 ${clock(seconds)}）。上一帧的转写（参考，不要重复）：\n${previous.slice(0, 1500)}\n请只写这一帧相对上一帧新增或变化的文字与公式（LaTeX）；没有变化就输出「无」。`
                                    : `第 ${index + 1}/${pseudo.length} 帧（时间 ${clock(seconds)}）。请转写画面中的文字与公式（LaTeX）；看不清标疑似，没有文字就输出「无」。`
                                const input = boardRegion ? await cropBoardFrame(slide.imageUrl, boardRegion) : slide.imageUrl
                                const text = await readFrameWithVision(client, input, context, controller.signal)
                                texts[String(seconds)] = text
                                finished++
                                if (mounted.current) {
                                    mark()
                                    const per = (Date.now() - visionStart) / Math.max(1, finished)
                                    uiSetEta(estimateRemaining(per, finished, pseudo.length))
                                    uiReportTask(finished / Math.max(1, pseudo.length) * 100, `视觉模型 ${finished}/${pseudo.length} 帧`)
                                }
                            }
                        }
                        await Promise.all(Array.from({length: workerCount}, (_, i) => worker(i)))

                        await saveVideoOcr(client, gCourse.id, gLecture.id, videoUrl, videoMode, texts)
                        videoSlides = pseudo.map(slide => ({...slide, text: texts[String(slide.seconds ?? 0)] ?? ''}))
                        await uiSettleTask()
                    }
                } catch (error) {
                    if (controller.signal.aborted) throw error
                    videoSlides = null
                    videoNote = `视频抽帧失败，已回退课件截图：${explainError(error)}`
                    uiEnterTask('recognize')
                }
            }
            const usedSlides = videoSlides
                ? (videoSettings.boardMode === 'force' ? [...pptSlides, ...videoSlides] : videoSlides)
                : pptSlides
            material = combineMaterial(usedSlides, {}, await usableTranscript(usedSlides.map(slide => slide.text ?? '')))
            if (!material) throw new Error('这一讲没有可用的课件文字或文字稿素材，无法生成笔记')
            let chunkMs: number | null = null
            let chunkCount = 0
            let finalMs: number | null = null
            let mapStart = 0
            let mergeStart = 0
            let finalStart = 0
            const tailEstimate = settingsRef.current.lastFinalMs ?? 40000
            const markdown = await generateNotes(gLecture.title, material.segments, client.llm, {
                signal: controller.signal,
                onProgress: info => {
                    phase = info.phase
                    if (!mounted.current) return
                    mark()
                    if (info.phase === 'map') {
                        uiEnsureTask('draft')
                        chunkCount = info.count
                        if (mapStart === 0) mapStart = Date.now()
                        const completed = info.index
                        const measured = (Date.now() - mapStart) / Math.max(1, completed)
                        if (measured > 50) chunkMs = measured
                        const perChunk = chunkMs ?? settingsRef.current.lastChunkMs ?? 15000
                        uiSetEta(estimateRemaining(perChunk, completed, info.count, tailEstimate))
                        uiReportTask(completed / Math.max(1, info.count) * 100, `第 ${completed}/${info.count} 段`)
                    } else if (info.phase === 'merge') {
                        uiEnsureTask('merge')
                        if (mergeStart === 0) mergeStart = Date.now()
                        const completed = info.index - 1
                        const perMerge = completed > 0 ? (Date.now() - mergeStart) / completed : (chunkMs ?? settingsRef.current.lastChunkMs ?? 15000)
                        uiSetEta(estimateRemaining(perMerge, completed, info.count, tailEstimate))
                        uiReportTask(completed / Math.max(1, info.count) * 100, `第 ${info.index}/${info.count} 段`)
                    } else if (info.phase === 'enrich') {
                        uiEnsureTask('final')
                        uiSetNoteView('preview')
                        uiSetEta(null)
                        uiReportTask(5, '补全证明与定义…')
                    } else {
                        if (finalStart === 0) finalStart = Date.now()
                        uiEnsureTask('final')
                        uiSetNoteView('preview')
                        uiSetEta(null)
                        uiReportTask(5, '生成中…')
                    }
                },
                onPartial: text => {
                    if ((phase === 'final' || phase === 'enrich') && mounted.current && uiAllow()) {
                        partialRef.current = text
                        mark()
                        const finalExpected = Math.max(1000, settingsRef.current.lastFinalMs ?? 40000)
                        const finalFraction = Math.min(0.98, (Date.now() - finalStart) / finalExpected)
                        uiReportTask(Math.min(96, 5 + finalFraction * 90), `已写 ${text.length} 字`)
                        uiSetEta(Math.max(0, finalExpected * (1 - finalFraction)))
                        if (partialTimer.current === null) {
                            partialTimer.current = window.setTimeout(() => {
                                partialTimer.current = null
                                if (mounted.current) uiSetDraft(partialRef.current)
                            }, 120)
                        }
                    }
                },
                onOutline: (index, outline) => {
                    if (mounted.current) uiSetOutlines(prev => [...prev, `第 ${index} 段提纲\n${outline}`])
                }
            }, classification, quick, settingsRef.current.sections)
            if (partialTimer.current !== null) {
                window.clearTimeout(partialTimer.current)
                partialTimer.current = null
            }
            if (finalStart > 0) finalMs = Date.now() - finalStart
            if (!mounted.current) return
            uiSetDraft(markdown)
            uiSetDirty(false)
            uiSetNoteView('preview')
            uiSetEta(null)
            const stored: StoredNote = {
                markdown,
                updatedAt: new Date().toISOString(),
                fingerprint: material.fingerprint,
                source: material.source,
                title: gLecture.title
            }
            await saveNote(client, gCourse.id, gLecture.id, stored, quick)
            void refreshGeneratedNotes(gCourse.id)
            if (ocrMsPerSlide !== null || chunkMs !== null || finalMs !== null || chunkCount > 0) {
                persist({
                    ...(ocrMsPerSlide !== null ? {lastOcrMsPerSlide: Math.round(ocrMsPerSlide)} : {}),
                    ...(chunkMs !== null ? {lastChunkMs: Math.round(chunkMs)} : {}),
                    ...(finalMs !== null ? {lastFinalMs: Math.round(finalMs)} : {}),
                    ...(chunkCount > 0 ? {lastChunkCount: chunkCount} : {})
                })
            }
            if (mounted.current) {
                uiSetNote(stored)
                uiReportTask(100, '完成')
                const visual = videoSlides ? '视频关键帧' : '课件文字'
                const label = material.source === 'mixed' ? `${visual} + 文字稿` : material.source === 'ppt' ? visual : '文字稿'
                const strategyNote = classification.college ? `${classification.family}·${classification.college}` : `${classification.family}类`
                const transcriptNote = transcriptRepaired ? '文字稿疑有口音或转写质量差，已按课堂内容推断校正' : transcriptRepairFailed ? '文字稿疑有口音或转写质量差，推断失败，已保留原文' : ''
                const extra = [skippedSlides > 0 ? `跳过 ${skippedSlides} 页读取失败的课件` : '', pptNote, videoNote, transcriptNote].filter(Boolean).join('；')
                uiSetNoteMessage(`已用${label}生成并保存（分类：${strategyNote}）${extra ? `（${extra}）` : ''}`)
            }
        } catch (error) {
            if (!mounted.current) return
            uiSetTask(null)
            uiSetEta(null)
            uiSetGenerateError(controller.signal.aborted ? '已取消生成' : explainError(error))
        } finally {
            if (uiAllow() && partialTimer.current !== null) {
                window.clearTimeout(partialTimer.current)
                partialTimer.current = null
            }
            if (mounted.current) uiSetGenerating(false)
            if (uiAllow()) abortRef.current = null
        }
    }

    generateRef.current = generate

    async function refreshGeneratedNotes(courseId?: string) {
        const id = courseId ?? course?.id
        if (!id) return
        try {
            const keys = await client.storage.keys()
            const prefix = noteKey(id, '')
            const map: Record<string, boolean> = {}
            for (const key of keys) {
                if (!key.startsWith(prefix)) continue
                const lectureId = key.slice(prefix.length).split(':')[0]
                if (lectureId) map[lectureId] = true
            }
            if (mounted.current && courseIdRef.current === id) setGeneratedNotes(map)
        } catch {
            /* status read failures are ignored */
        }
    }

    function requestGenerate() {
        if (!course || !lecture) return
        const id = course.id + ':' + lecture.id
        if (noteQueueRef.current.some(item => item.id === id)) return
        const task: NoteQueueTask = {
            id, courseId: course.id, lectureId: lecture.id,
            course, lecture, detail: detail ?? null, status: 'queued'
        }
        noteQueueRef.current = [...noteQueueRef.current, task]
        setQueue(noteQueueRef.current)
        void pumpQueue()
    }

    function cancelQueued() {
        if (!course || !lecture) return
        const id = course.id + ':' + lecture.id
        noteQueueRef.current = noteQueueRef.current.filter(item => !(item.id === id && item.status === 'queued'))
        setQueue(noteQueueRef.current)
    }

    function cancelCurrent() {
        if (!course || !lecture) return
        const id = course.id + ':' + lecture.id
        const controller = taskControllersRef.current.get(id)
        if (controller) controller.abort()
        else abortRef.current?.abort()
    }

    async function pumpQueue() {
        if (queueRunningRef.current) return
        queueRunningRef.current = true
        if (mounted.current) setQueueRunning(true)
        try {
            while (true) {
                const next = noteQueueRef.current.find(item => item.status === 'queued')
                if (!next) break
                noteQueueRef.current = noteQueueRef.current.map(item => item.id === next.id ? {...item, status: 'running' as const} : item)
                setQueue(noteQueueRef.current)
                const controller = new AbortController()
                taskControllersRef.current.set(next.id, controller)
                try {
                    await generateRef.current?.({course: next.course, lecture: next.lecture, detail: next.detail, controller})
                } catch {
                    /* generate records its own error */
                }
                taskControllersRef.current.delete(next.id)
                noteQueueRef.current = noteQueueRef.current.filter(item => item.id !== next.id)
                setQueue(noteQueueRef.current)
                void refreshGeneratedNotes()
            }
        } finally {
            queueRunningRef.current = false
            if (mounted.current) setQueueRunning(false)
        }
    }

    async function saveCurrentNote() {
        if (!course || !lecture) return
        try {
            const stored: StoredNote = {
                markdown: draft,
                updatedAt: new Date().toISOString(),
                title: lecture.title,
                ...(note?.fingerprint ? {fingerprint: note.fingerprint} : {}),
                ...(note?.source ? {source: note.source} : {})
            }
            await saveNote(client, course.id, lecture.id, stored, settingsRef.current.quick === true)
            if (!mounted.current) return
            setNote(stored)
            setDirty(false)
            setNoteMessage('已保存')
        } catch (error) {
            if (mounted.current) setNoteMessage(explainError(error))
        }
    }

    const currentClassification = course ? classifyCourse({
        title: detail?.title ?? course.title,
        college: detail?.department ?? course.department,
        code: detail?.code
    }) : null
    const sectionFamily: CourseFamily = currentClassification?.family ?? '通用'

    function openSections() {
        const stored = settingsRef.current.sections
        const validZh = noteSections(sectionFamily).filter(section => stored?.[sectionFamily]?.includes(section))
        const validEn = EN_SECTIONS.filter(section => stored?.en?.includes(section))
        setSectionDraft({
            zh: validZh.length > 0 ? validZh : noteSections(sectionFamily).filter(section => section !== '时间轴要点'),
            en: validEn.length > 0 ? validEn : EN_SECTIONS.filter(section => section !== 'Timeline')
        })
        setSectionsOpen(true)
    }

    function toggleSection(group: 'zh' | 'en', section: string) {
        setSectionDraft(prev => {
            const list = prev[group]
            return {...prev, [group]: list.includes(section) ? list.filter(item => item !== section) : [...list, section]}
        })
    }

    function resetSections() {
        setSectionDraft({
            zh: noteSections(sectionFamily).filter(section => section !== '时间轴要点'),
            en: EN_SECTIONS.filter(section => section !== 'Timeline')
        })
    }

    function saveSections() {
        const zh = noteSections(sectionFamily).filter(section => sectionDraft.zh.includes(section))
        const en = EN_SECTIONS.filter(section => sectionDraft.en.includes(section))
        if (!zh.length || !en.length) return
        persist({sections: {...(settingsRef.current.sections ?? {}), [sectionFamily]: zh, en}})
        setSectionsOpen(false)
    }

    async function downloadNote() {
        if (!lecture || !draft.trim() || downloadBusy) return
        setDownloadBusy(true)
        try {
            const result = await client.transfer.save({
                requestId: nextSaveRequestId(),
                suggestedName: markdownFileName(lecture.title),
                content: {type: 'text/markdown', bytes: new TextEncoder().encode(draft)}
            })
            if (mounted.current) setNoteMessage(result.saved ? '已下载' : '已取消下载')
        } catch (error) {
            if (mounted.current) setNoteMessage(explainError(error))
        } finally {
            if (mounted.current) setDownloadBusy(false)
        }
    }

    async function openOriginal() {
        if (!course || !lecture) return
        setOpenError('')
        try {
            await client.browser.open({
                url: livingroomUrl(course.id, lecture.id),
                title: `${lecture.title} · iCourse`.slice(0, 80),
                allowedOrigins: [ICOURSE_ORIGIN],
                auth: 'fudan-uis'
            })
        } catch (error) {
            if (mounted.current) setOpenError(explainError(error))
        }
    }

    function changeTab(tab: DetailTab) {
        setDetailTab(tab)
        if (tab === 'ppt' && slides === null && !pptBusy) void loadSlides()
        if (tab === 'note' || tab === 'ppt' || tab === 'transcript') {
            if (tab === 'note' && note === null && course && lecture && !dirty) void loadStoredNote(course.id, lecture.id)
        }
    }

    const visibleCourses = useMemo(() => {
        const keyword = filter.trim().toLowerCase()
        if (!keyword) return courses
        return courses.filter(item => `${item.title} ${item.teacher} ${item.department ?? ''}`.toLowerCase().includes(keyword))
    }, [courses, filter])

    courseIdRef.current = course?.id
    lectureIdRef.current = lecture?.id
    const viewingTask = queue.find(entry => entry.courseId === course?.id && entry.lectureId === lecture?.id)
    const viewingRunning = viewingTask?.status === 'running'
    const transcriptVisible = transcript ? (showAllTranscript ? transcript : transcript.slice(0, 200)) : []
    const llmStage = task !== null && (task.key === 'draft' || task.key === 'merge' || task.key === 'final')
    const llmTail = (settings.lastChunkCount ?? 6) * (settings.lastChunkMs ?? 15000) + (settings.lastFinalMs ?? 40000)
    const mediaCapable = typeof client.media?.open === 'function'
    const totalRemaining = eta === null ? null : (llmStage ? eta : eta + llmTail)
    const runningLectureIds = new Set(queue.filter(entry => entry.status === 'running' && entry.courseId === course?.id).map(entry => entry.lectureId))
    const orderedLectures = detail
        ? (runningLectureIds.size > 0 ? [...detail.lectures].sort((a, b) => Number(runningLectureIds.has(b.id)) - Number(runningLectureIds.has(a.id))) : detail.lectures)
        : []

    return (
        <div className="app">
            {settingsOpen && (
                <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
                    <div className="modal" role="dialog" aria-modal="true" aria-label="高级设置" onClick={event => event.stopPropagation()}>
                        <h2>高级设置</h2>
                        <label className="setting-row">
                            <span title="板书直接用视觉模型识别视频帧，自动框选黑板区域（失败取整帧）；视频抽帧失败会回退课件截图。">板书识别设置</span>
                            <select className="wide" value={mediaCapable ? videoDraft.boardMode : 'auto'} disabled={!mediaCapable}
                                    title={mediaCapable ? undefined : '当前宿主未提供媒体访问能力，将只使用课件识别'}
                                    onChange={event => setVideoDraft(prev => ({...prev, boardMode: event.target.value as VideoSettings['boardMode']}))}>
                                <option value="auto">自动（PPT 相关度低或大量重复时才抽帧读取板书）</option>
                                <option value="force">强制识别板书（同时识别 PPT 与课程板书）</option>
                            </select>
                        </label>
                        <label className="setting-row" title="课件与文字稿的术语重合率低于此值即判 PPT 相关度低：课件 OCR 差时改用视觉模型识别截图，自动模式下相关度低或大量重复时抽帧识别板书">
                            <span>相关度阈值</span>
                            <input type="number" min={0} max={1} step={0.01} value={videoDraft.relevance}
                                   onChange={event => setVideoDraft(prev => ({...prev, relevance: Number(event.target.value)}))}/>
                        </label>
                        <label className="setting-row">
                            <span>采样间隔（秒）</span>
                            <select value={videoDraft.intervalSec} disabled={!mediaCapable}
                                    onChange={event => setVideoDraft(prev => ({...prev, intervalSec: Number(event.target.value)}))}>
                                {[10, 20, 30, 60].map(value => <option key={value} value={value}>{value}</option>)}
                            </select>
                        </label>
                        <label className="setting-row">
                            <span>帧宽</span>
                            <select value={videoDraft.width} disabled={!mediaCapable}
                                    onChange={event => setVideoDraft(prev => ({...prev, width: Number(event.target.value)}))}>
                                {[1280, 960, 640].map(value => <option key={value} value={value}>{value}</option>)}
                            </select>
                        </label>
                        <label className="setting-row">
                            <span>最大帧数</span>
                            <input type="number" min={10} max={400} value={videoDraft.maxFrames} disabled={!mediaCapable}
                                   onChange={event => setVideoDraft(prev => ({...prev, maxFrames: Number(event.target.value)}))}/>
                        </label>
                        <div className="modal-actions">
                            <button className="primary" onClick={() => {
                                persist({video: normalizeVideoSettings(mediaCapable ? videoDraft : {...videoDraft, boardMode: 'auto'})})
                                setSettingsOpen(false)
                            }}>保存</button>
                            <button onClick={() => setVideoDraft(VIDEO_DEFAULTS)}>恢复默认</button>
                            <button onClick={() => setSettingsOpen(false)}>取消</button>
                        </div>
                    </div>
                </div>
            )}

            {sectionsOpen && (
                <div className="modal-backdrop" onClick={() => setSectionsOpen(false)}>
                    <div className="modal" role="dialog" aria-modal="true" aria-label="笔记板块" onClick={event => event.stopPropagation()}>
                        <h2>笔记板块</h2>
                        <h3 className="modal-section">中文学科板块（{sectionFamily}类）</h3>
                        {noteSections(sectionFamily).map(section => (
                            <label key={`zh-${section}`} className="setting-row">
                                <span>{section}</span>
                                <input type="checkbox" checked={sectionDraft.zh.includes(section)}
                                       disabled={sectionDraft.zh.includes(section) && sectionDraft.zh.length === 1}
                                       onChange={() => toggleSection('zh', section)}/>
                            </label>
                        ))}
                        <h3 className="modal-section">英文模板板块（English）</h3>
                        {EN_SECTIONS.map(section => (
                            <label key={`en-${section}`} className="setting-row">
                                <span>{section}</span>
                                <input type="checkbox" checked={sectionDraft.en.includes(section)}
                                       disabled={sectionDraft.en.includes(section) && sectionDraft.en.length === 1}
                                       onChange={() => toggleSection('en', section)}/>
                            </label>
                        ))}
                        <div className="modal-actions">
                            <button onClick={() => setSectionsOpen(false)}>取消</button>
                            <button onClick={resetSections}>恢复默认</button>
                            <button className="primary" onClick={saveSections}>保存</button>
                        </div>
                    </div>
                </div>
            )}

            {diagnoseOpen && (
                <div className="modal-backdrop" onClick={() => setDiagnoseOpen(false)}>
                    <div className="modal" role="dialog" aria-modal="true" aria-label="诊断" onClick={event => event.stopPropagation()}>
                        <h2>诊断</h2>
                        <ProbePanel client={client} />
                        <div className="modal-actions">
                            <button onClick={() => setDiagnoseOpen(false)}>关闭</button>
                        </div>
                    </div>
                </div>
            )}

            <div className="columns">
                <section className="pane courses" aria-busy={coursesBusy}>
                    <div className="pane-head">
                        <h2>课程</h2>
                        <button className="icon-button" aria-label="刷新" title="刷新" onClick={() => void (mode === 'mine' ? loadMyCourses() : runSearch())} disabled={coursesBusy}>
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M20 11a8 8 0 1 0-2.34 5.66" />
                                <path d="M20 4v7h-7" />
                            </svg>
                        </button>
                    </div>
                    <div className="tags" role="group" aria-label="课程来源">
                        <button className={mode === 'mine' ? 'tag active' : 'tag'} aria-pressed={mode === 'mine'} onClick={() => switchMode('mine')}>我的课程</button>
                        <button className={mode === 'search' ? 'tag active' : 'tag'} aria-pressed={mode === 'search'} onClick={() => switchMode('search')}>全站搜索</button>
                    </div>
                    <div className="pane-controls">
                        {mode === 'search' && (terms && terms.length > 0
                            ? <select className="term-select" value={term} disabled={termsBusy} onChange={event => setTerm(event.target.value)}>
                                {terms.map(item => <option key={item.term} value={item.term}>{item.name || item.term}（{item.total} 门）</option>)}
                              </select>
                            : <select className="term-select" disabled aria-busy={termsBusy}>
                                <option>{termsBusy ? '正在探测学期…' : '暂未探测到学期'}</option>
                              </select>)}
                        <input className="search" type="search" placeholder={mode === 'mine' ? '在我的课程中筛选' : '输入课程名/教师后刷新搜索'} value={filter}
                            onChange={event => setFilter(event.target.value)} />
                    </div>
                    {coursesError && <p className="error" role="alert">{coursesError}</p>}
                    <ul className="list">
                        {visibleCourses.map(item => (
                            <li key={item.id}>
                                <button className={course?.id === item.id ? 'item active' : 'item'} aria-pressed={course?.id === item.id}
                                    onClick={() => openCourse(item)}>
                                    <b>{item.title}</b>
                                    <small>{[item.teacher, item.department].filter(Boolean).join(' · ') || '—'}</small>
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>

                <section className="pane lectures" aria-busy={detailBusy}>
                    <div className="pane-head">
                        <span className="pane-title">
                            <h2>讲次</h2>
                            {queue.length > 0 && (
                                <button className="queue-entry" aria-expanded={queueOpen} onClick={() => setQueueOpen(value => !value)}>队列 {queue.length}{queueRunning ? '（运行中）' : ''}</button>
                            )}
                        </span>
                    </div>
                    {queueOpen && queue.length > 0 && (
                        <div className="queue-panel" role="region" aria-label="生成队列">
                            {queue.map(item => (
                                <div key={item.id} className="queue-item">
                                    <span className="queue-name">{item.course.title} · {item.lecture.title}</span>
                                    <span className={'lecture-state ' + (item.status === 'running' ? 'running' : 'queued')}>{item.status === 'running' ? '生成中' : '排队中'}</span>
                                </div>
                            ))}
                        </div>
                    )}
                    {!course && <p className="empty-state">先选择一门课程</p>}
                    {detailBusy && <p className="status" role="status">正在读取讲次…</p>}
                    {detailError && <p className="error" role="alert">{detailError}</p>}
                    {detail && detail.lectures.length === 0 && !detailBusy && <p className="empty-state">这门课暂无讲次</p>}
                    <ul className="list">
                        {orderedLectures.map(item => {
                            const queued = queue.find(entry => entry.courseId === course?.id && entry.lectureId === item.id)
                            const generated = generatedNotes[item.id] === true
                            const status = queued?.status === 'running' ? '生成中' : queued ? '排队中' : generated ? '已生成' : (item.playback === '1' ? '可生成' : '')
                            const statusClass = queued?.status === 'running' ? 'running' : queued ? 'queued' : (generated ? 'done' : '')
                            return (
                            <li key={item.id} className="lecture-row">
                                <button className={(lecture?.id === item.id ? 'item active' : 'item') + (queued?.status === 'running' ? ' running-card' : '')} aria-pressed={lecture?.id === item.id} onClick={() => openLecture(item)}>
                                    <span className="lecture-item-head">
                                        <b>{item.title}</b>
                                        {status && <span className={'lecture-state' + (statusClass ? ' ' + statusClass : '')}>{status}</span>}
                                    </span>
                                    <small>{item.date}{item.lecturer ? ` · ${item.lecturer}` : ''}</small>
                                </button>
                            </li>
                        )})}
                    </ul>
                </section>

                {!lecture && (
                    <div className="detail-placeholder">
                        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9z" />
                            <path d="M15 3v6h6" />
                        </svg>
                        <h3>未选择讲次</h3>
                    </div>
                )}
                {lecture && (
                    <section className="pane detail">
                        {openError && <p className="error" role="alert">{openError}</p>}
                        <div className="detail-tabs-row">
                            <nav className="tabs" role="group" aria-label="讲次内容">
                                <button className={detailTab === 'transcript' ? 'tab active' : 'tab'} aria-pressed={detailTab === 'transcript'} onClick={() => changeTab('transcript')}>文字稿</button>
                                <button className={detailTab === 'ppt' ? 'tab active' : 'tab'} aria-pressed={detailTab === 'ppt'} onClick={() => changeTab('ppt')}>课件</button>
                                <button className={detailTab === 'note' ? 'tab active' : 'tab'} aria-pressed={detailTab === 'note'} onClick={() => changeTab('note')}>笔记</button>
                            </nav>
                            <div className="tabs detail-actions">
                                <button className="tab" onClick={() => void openOriginal()}>
                                    iCourse
                                    <svg className="detail-action-icon" viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M14 4h6v6" />
                                        <path d="M20 4l-9 9" />
                                        <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
                                    </svg>
                                </button>
                                <button className="tab" onClick={() => setDiagnoseOpen(true)}>诊断</button>
                                <button className="tab" onClick={() => {
                                    setVideoDraft(normalizeVideoSettings(settingsRef.current.video))
                                    setSettingsOpen(true)
                                }}>高级设置</button>
                            </div>
                        </div>

                        {detailTab === 'transcript' && (
                            <div className="tab-body" aria-busy={transcriptBusy}>
                                {transcriptBusy && <p className="status" role="status">正在读取文字稿…</p>}
                                {transcriptError && <div className="error-row"><p className="error" role="alert">{transcriptError}</p><button onClick={() => void loadTranscript(lecture.id)}>重试</button></div>}
                                {transcript && transcript.length === 0 && <p className="empty-state">平台未提供这一讲的文字稿</p>}
                                {transcript && transcript.length > 0 && (
                                    <div className="transcript">
                                        {transcriptVisible.map((segment, index) => (
                                            <p key={index}><span className="at">{clock(segment.start)}</span>{segment.text}</p>
                                        ))}
                                        {!showAllTranscript && transcript.length > 200 && (
                                            <button onClick={() => setShowAllTranscript(true)}>显示全部（共 {transcript.length} 段）</button>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {detailTab === 'ppt' && (
                            <div className="tab-body" aria-busy={pptBusy}>
                                {pptBusy && <p className="status" role="status">正在读取课件索引…</p>}
                                {pptError && <div className="error-row"><p className="error" role="alert">{pptError}</p><button onClick={() => void loadSlides()}>重试</button></div>}
                                {slides && slides.length === 0 && <p className="empty-state">平台未给出这一讲的课件</p>}
                                {slides && slides.length > 0 && (
                                    <>
                                        <div className="toolbar">
                                            <small>共 {slides.length} 页{slides.some(s => s.text || ocrText[s.imageUrl]) ? '（已有课件文字）' : '（索引不含文字；生成笔记时会先 OCR 课件截图）'}</small>
                                            <button onClick={() => void loadSlideImages()}>加载图片（前 {MAX_SLIDE_IMAGES} 张）</button>
                                        </div>
                                        {slideImageNote && <p className="status" role="status">{slideImageNote}</p>}
                                        <div className="slides">
                                            {slides.map(slide => (
                                                <figure key={slide.imageUrl} className="slide">
                                                    {slideImages[slide.imageUrl]
                                                        ? <img src={slideImages[slide.imageUrl]} alt={`第 ${slide.order} 页`} />
                                                        : <div className="slide-placeholder">第 {slide.order} 页{slide.at ? ` · ${slide.at}` : ''}</div>}
                                                    {(slide.text || ocrText[slide.imageUrl]) && <figcaption>{slide.text || ocrText[slide.imageUrl]}</figcaption>}
                                                </figure>
                                            ))}
                                        </div>
                                    </>
                                )}
                            </div>
                        )}

                        {detailTab === 'note' && (
                            <div className="tab-body">
                                <div className="toolbar">
                                    <button className="primary" disabled={!!viewingTask} onClick={requestGenerate}>生成笔记</button>
                                    <span className="tabs" role="group" aria-label="笔记长度">
                                        <button className={settings.quick !== true ? 'tab active' : 'tab'} aria-pressed={settings.quick !== true} disabled={viewingRunning} onClick={() => {
                                            persist({quick: false})
                                            if (course && lecture) void loadStoredNote(course.id, lecture.id)
                                        }}>完整</button>
                                        <button className={settings.quick === true ? 'tab active' : 'tab'} aria-pressed={settings.quick === true} disabled={viewingRunning} onClick={() => {
                                            persist({quick: true})
                                            if (course && lecture) void loadStoredNote(course.id, lecture.id)
                                        }}>摘要</button>
                                    </span>
                                    {viewingRunning && <button onClick={cancelCurrent}>取消生成</button>}
                                    {viewingTask?.status === 'queued' && <button onClick={cancelQueued}>取消排队</button>}
                                    <button disabled={!draft.trim() || viewingRunning} onClick={() => void saveCurrentNote()}>保存</button>
                                    <button disabled={!draft.trim() || downloadBusy} onClick={() => void downloadNote()}>下载</button>
                                    <button disabled={!currentClassification} onClick={openSections}>板块</button>
                                    <span className="view-toggle" role="group" aria-label="笔记视图">
                                        <button className={noteView === 'preview' ? 'tag active' : 'tag'} aria-pressed={noteView === 'preview'} onClick={() => setNoteView('preview')}>预览</button>
                                        <button className={noteView === 'edit' ? 'tag active' : 'tag'} aria-pressed={noteView === 'edit'} onClick={() => setNoteView('edit')}>编辑</button>
                                    </span>
                                </div>
                                {task && (
                                    <div className="task-progress" role="status" aria-live="polite">
                                        <div className="task-head">
                                            <span className="task-step">步骤 {task.index}/{task.total}</span>
                                            <span className="task-title">{task.title}</span>
                                            <span className="task-percent">{task.percent.toFixed(2)}%</span>
                                        </div>
                                        <div className="task-bar" aria-hidden="true">
                                            <div className="task-fill" key={task.index} style={{width: `${task.percent}%`}} />
                                        </div>
                                        <div className="task-meta">
                                            {task.detail && <span>{task.detail}</span>}
                                            <span>已用 {formatEta(elapsed * 1000) || '0 秒'}</span>
                                            {eta !== null && formatEta(eta) && <span>本步还需 {formatEta(eta)}</span>}
                                            {totalRemaining !== null && formatEta(totalRemaining) && <span><b>总共还需 {formatEta(totalRemaining)}</b></span>}
                                            {task.next && <span>下一步：{task.next}</span>}
                                        </div>
                                    </div>
                                )}
                                {outlines.length > 0 && (
                                    <details className="outlines">
                                        <summary>过程稿（{outlines.length} 段提纲，可展开查看）</summary>
                                        {outlines.map((outline, index) => <pre key={index}>{outline}</pre>)}
                                    </details>
                                )}
                                {generateError && <p className="error" role="alert">{generateError}</p>}
                                {noteMessage && <p className="status" role="status">{noteMessage}</p>}
                                {noteView === 'preview' ? (
                                    <div className="markdown-preview">
                                        {draft.trim()
                                            ? <Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, {throwOnError: false, errorColor: 'var(--color-text-muted)'}]]}>{normalizeNoteMarkdown(draft)}</Markdown>
                                            : <p className="empty-state">还没有笔记。点击「生成笔记」后，这里会实时显示排版好的 Markdown。</p>}
                                    </div>
                                ) : (
                                    <textarea className="note-editor" value={draft} spellCheck={false}
                                        placeholder="点击「生成笔记」：会先识别课件截图文字（OCR）并结合文字稿生成；生成后可在此编辑。"
                                        onChange={event => {
                                            setDraft(event.target.value)
                                            setDirty(true)
                                            setNoteMessage('')
                                        }} />
                                )}
                            </div>
                        )}
                    </section>
                )}
            </div>
        </div>
    )
}

function ProbePanel({client}: {client: PluginClient}) {
    const [steps, setSteps] = useState<ProbeStep[]>([])
    const [busy, setBusy] = useState(false)
    async function run() {
        setBusy(true)
        setSteps([])
        try {
            await runProbe(client, step => setSteps(prev => [...prev, step]))
        } finally {
            setBusy(false)
        }
    }
    return (
        <div className="probe">
            <p className="probe-intro">在已连校园网、已登录 FduNav 账号时运行：确认插件沙箱能否访问 iCourse 接口（阶段 0 探针）。</p>
            <button className="primary" disabled={busy} onClick={() => void run()}>{busy ? '检测中…' : '运行诊断'}</button>
            <ul className="probe-steps">
                {steps.map((step, index) => (
                    <li key={index} className={step.ok ? 'ok' : 'bad'}>
                        <b>{step.ok ? '✓' : '✗'} {step.name}</b>
                        <div>{step.detail}</div>
                    </li>
                ))}
            </ul>
        </div>
    )
}
