import type {HostClient} from '../host'
import {parseCourseDetail, parseCourseList, parseMyCourses, parsePptIndex, parseSubInfo, parseTranscript} from './parse'
import type {CourseDetail, CourseListPage, PptSlide, SubInfo, TranscriptSegment} from './types'

export const ICOURSE_ORIGIN = 'https://icourse.fudan.edu.cn'
export const TENANT = '222'

export function explainError(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error ?? '')
    if (/不允许重定向/.test(message)) {
        return 'iCourse 会话不存在或已过期：请先在 FduNav 日历里对一门课点一次「课程回放」完成 iCourse 登录'
    }
    if (/目标网络未获准/.test(message)) {
        return '宿主网络策略拦截了 iCourse 地址（该域名可能解析到校内网段，宿主默认只放行公网地址）'
    }
    if (/DNS|ENOTFOUND|EAI_AGAIN|resolve|lookup/i.test(message)) {
        return '无法解析 icourse.fudan.edu.cn：请确认已连接校园网（该域名只在校园网内有 DNS 记录）'
    }
    if (/请先登录/.test(message)) {
        return '请先在 FduNav 登录复旦统一身份账号'
    }
    if (/仅支持静态图片类型/.test(message)) {
        return '课件图片获取失败：可能不是图片响应，或 iCourse 会话已过期'
    }
    if (/缺少所需权限|缺少对应|未声明/.test(message)) {
        return '插件缺少所需权限，请在插件管理中授予网络与复旦统一身份权限'
    }
    if (/超时|取消|abort/i.test(message)) {
        return '请求超时或被取消，请稍后重试'
    }
    if (message === '插件操作失败，请重试。') {
        return '宿主请求失败（常见于网络超时或波动），请稍后重试'
    }
    return message || 'iCourse 请求失败'
}

export interface CourseListOptions {
    page?: number
    perPage?: number
    title?: string
}

export interface IcourseApi {
    myCourses(options?: {page?: number; perPage?: number; search?: string}): Promise<CourseListPage>
    courseList(term: string, options?: CourseListOptions): Promise<CourseListPage>
    courseDetail(courseId: string): Promise<CourseDetail>
    subInfo(courseId: string, subId: string): Promise<SubInfo>
    transcript(subId: string): Promise<TranscriptSegment[]>
    pptIndex(courseId: string, subId: string): Promise<PptSlide[]>
    slideImageData(imageUrl: string): Promise<string>
}

export function livingroomUrl(courseId: string, subId: string): string {
    return `${ICOURSE_ORIGIN}/livingroom?course_id=${encodeURIComponent(courseId)}&sub_id=${encodeURIComponent(subId)}&tenant_code=${TENANT}`
}

export function courseDetailUrl(courseId: string): string {
    return `${ICOURSE_ORIGIN}/coursedetail?course_id=${encodeURIComponent(courseId)}&tenant_code=${TENANT}`
}

export function createIcourseApi(client: HostClient): IcourseApi {
    async function fetchText(path: string, params: Record<string, string | number | undefined>) {
        const url = new URL(path, ICOURSE_ORIGIN)
        for (const [key, value] of Object.entries(params)) {
            if (value !== undefined) url.searchParams.set(key, String(value))
        }
        const response = await client.sessions.fetch({url: url.href, method: 'GET', auth: 'fudan-uis', responseType: 'text', timeoutMs: 20000})
        return {url: url.href, status: response.status, ok: response.ok, text: typeof response.body === 'string' ? response.body : ''}
    }

    async function getJson(path: string, params: Record<string, string | number | undefined>): Promise<unknown> {
        const response = await fetchText(path, params)
        if (response.status === 401 || response.status === 403) {
            throw new Error(`iCourse 会话缺失或已过期（HTTP ${response.status}）：请先在 FduNav 日历里对一门课点一次「课程回放」完成 iCourse 登录`)
        }
        if (!response.ok) throw new Error(`iCourse 请求失败（HTTP ${response.status}）`)
        if (!response.text.trim()) throw new Error(`iCourse 返回了空响应（HTTP ${response.status}）`)
        try {
            return JSON.parse(response.text)
        } catch {
            throw new Error(`iCourse 返回的不是 JSON（HTTP ${response.status}），可能登录已过期或平台改版`)
        }
    }

    return {
        async myCourses(options = {}) {
            const value = await getJson('/portal/vlabpassportapi/v1/account-profile/course', {
                model: '', search: options.search ?? '', course_type: '', nowpage: options.page ?? 1, 'per-page': options.perPage ?? 50
            })
            return parseMyCourses(value)
        },
        async courseList(term, options = {}) {
            const value = await getJson('/portal/courseapi/v3/multi-search/get-course-list', {
                tenant: TENANT, term, page: options.page ?? 1, per_page: options.perPage ?? 50, title: options.title
            })
            return parseCourseList(value)
        },
        async courseDetail(courseId) {
            const value = await getJson('/courseapi/v3/multi-search/get-course-detail', {course_id: courseId})
            return parseCourseDetail(value)
        },
        async subInfo(courseId, subId) {
            const value = await getJson('/courseapi/v3/portal-home-setting/get-sub-info', {course_id: courseId, sub_id: subId})
            return parseSubInfo(value)
        },
        async transcript(subId) {
            const value = await getJson('/courseapi/v3/web-socket/search-trans-result', {sub_id: subId, format: 'json'})
            return parseTranscript(value)
        },
        async pptIndex(courseId, subId) {
            const value = await getJson('/pptnote/v1/schedule/search-ppt', {
                course_id: courseId, sub_id: subId, page: 1, per_page: 200
            })
            return parsePptIndex(value)
        },
        async slideImageData(imageUrl) {
            if (!imageUrl.startsWith(ICOURSE_ORIGIN + '/')) throw new Error('课件图片地址不在 iCourse 域内，已拒绝加载')
            let lastError: unknown = null
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    const response = await client.sessions.fetch({
                        url: imageUrl, method: 'GET', auth: 'fudan-uis', responseType: 'dataUrl', timeoutMs: 60000
                    })
                    if (!response.ok || typeof response.body !== 'string' || !response.body.startsWith('data:image/')) {
                        throw new Error(`课件图片获取失败（HTTP ${response.status}）`)
                    }
                    return response.body
                } catch (error) {
                    lastError = error
                    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 500))
                }
            }
            throw lastError instanceof Error ? lastError : new Error('课件图片获取失败')
        }
    }
}

export interface TermInfo {
    term: string
    name: string
    total: number
}

export async function findTerms(api: IcourseApi, range: {from?: number; to?: number} = {}): Promise<TermInfo[]> {
    const from = range.from ?? 40
    const to = range.to ?? 10
    const codes: number[] = []
    for (let code = from; code >= to; code--) codes.push(code)
    const found: TermInfo[] = []
    let lastError: unknown = null
    for (let index = 0; index < codes.length; index += 4) {
        const batch = codes.slice(index, index + 4)
        const results = await Promise.all(batch.map(async code => {
            try {
                return {code, page: await api.courseList(String(code), {perPage: 1})}
            } catch (error) {
                return {code, error}
            }
        }))
        for (const result of results) {
            if ('page' in result && result.page) {
                if (result.page.total > 0) {
                    found.push({term: String(result.code), name: result.page.list[0]?.term ?? String(result.code), total: result.page.total})
                }
            } else if ('error' in result) {
                lastError = result.error
            }
        }
    }
    if (!found.length && lastError) throw lastError
    return found
}
