import type {PluginClient} from '@fdunav/sdk'
import {createIcourseApi, explainError, ICOURSE_ORIGIN} from './icourse'

export interface ProbeStep {
    name: string
    ok: boolean
    detail: string
}

export async function runProbe(client: PluginClient, report: (step: ProbeStep) => void): Promise<void> {
    const step = (name: string, ok: boolean, detail: string) => report({name, ok, detail})

    try {
        const auth = await client.auth.getStatus('fudan-uis')
        step('宿主学校账号', auth.signedIn, JSON.stringify(auth))
    } catch (error) {
        step('宿主学校账号', false, explainError(error))
    }

    try {
        const response = await client.net.fetch({
            url: ICOURSE_ORIGIN + '/userapi/v1/infosimple', method: 'GET', auth: 'fudan-uis', responseType: 'text'
        })
        const body = typeof response.body === 'string' ? response.body : JSON.stringify(response.body ?? null)
        step('iCourse 身份接口', response.ok, `status=${response.status}，body=${body.slice(0, 240)}`)
    } catch (error) {
        step('iCourse 身份接口', false, explainError(error))
    }

    const api = createIcourseApi(client)
    try {
        const page = await api.myCourses({perPage: 50})
        step('我的 iCourse 课程', true, `total=${page.total}，示例=${page.list[0]?.title ?? '无'}`)
    } catch (error) {
        step('我的 iCourse 课程', false, explainError(error))
    }

    try {
        const enabled = await client.llm.status()
        step('宿主模型可用', enabled, enabled ? '已启用' : '未在宿主设置中启用模型')
    } catch (error) {
        step('宿主模型可用', false, explainError(error))
    }
}
