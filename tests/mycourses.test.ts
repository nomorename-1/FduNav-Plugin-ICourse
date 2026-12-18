import {describe, expect, it} from 'vitest'
import {parseMyCourses} from '../src/api/parse'

describe('parseMyCourses', () => {
    it('parses the account-profile course envelope (code 1000, status 200)', () => {
        const page = parseMyCourses({
            message: '',
            code: 1000,
            status: 200,
            params: {
                result: {
                    data: [
                        {Id: 41707, Title: '新时代实践教育Ⅰ', Teacher: '黄橙', KkxyName: '305 计算与智能创新学院', TermName: '2026-20271'},
                        {Id: 41539, Title: '高级英语', Teacher: '林维'},
                        {Id: 'bad', Title: '坏数据'}
                    ],
                    page: 1,
                    total: 3,
                    'per-page': 10
                }
            }
        })
        expect(page.total).toBe(3)
        expect(page.list).toEqual([
            {id: '41707', title: '新时代实践教育Ⅰ', teacher: '黄橙', department: '305 计算与智能创新学院', term: '2026-20271'},
            {id: '41539', title: '高级英语', teacher: '林维'}
        ])
    })

    it('throws on a failed envelope and on a missing list', () => {
        expect(() => parseMyCourses({code: 1001, message: '未登录'})).toThrow('未登录')
        expect(() => parseMyCourses({code: 1000, status: 200, params: {result: {}}})).toThrow('格式已变化')
    })
})
