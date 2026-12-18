import {describe, expect, it} from 'vitest'
import {parseCourseDetail, parseCourseList, parsePptIndex, parseSubInfo, parseTranscript} from '../src/api/parse'

describe('parseCourseList', () => {
    it('maps course list items and skips invalid ids', () => {
        const page = parseCourseList({
            code: 0,
            data: {
                total: 2,
                list: [
                    {id: 123, title: '数学分析', realname: '张三', term_name: '2025-2026-1'},
                    {course_id: '456', title: '力学', teacher: '李四', kkxy_name: '物理系'},
                    {id: 'abc', title: '坏数据'}
                ]
            }
        })
        expect(page.total).toBe(2)
        expect(page.list).toHaveLength(2)
        expect(page.list[0]).toMatchObject({id: '123', title: '数学分析', teacher: '张三', term: '2025-2026-1'})
        expect(page.list[1]).toMatchObject({id: '456', title: '力学', teacher: '李四', department: '物理系'})
    })

    it('throws on a failed envelope', () => {
        expect(() => parseCourseList({code: 400, msg: '未登录'})).toThrow('未登录')
    })

    it('throws on an unexpected shape', () => {
        expect(() => parseCourseList({code: 0, data: {}})).toThrow('格式已变化')
    })
})

describe('parseCourseDetail', () => {
    it('walks the year/month/day lecture tree', () => {
        const detail = parseCourseDetail({
            code: 0,
            data: {
                title: '数学分析',
                realname: '张三',
                sub_list: {
                    '2026': {
                        '03': {
                            '05': [
                                {id: 11, sub_title: '2026-03-05第6-8节', playback_status: '1', lecturer_name: '张三'}
                            ],
                            '01': [
                                {id: 9, sub_title: '', playback_status: '0'},
                                {id: 9, sub_title: '重复', playback_status: '0'}
                            ]
                        }
                    }
                }
            }
        })
        expect(detail.title).toBe('数学分析')
        expect(detail.teacher).toBe('张三')
        expect(detail.lectures).toEqual([
            {id: '9', title: '2026-03-01', date: '2026-03-01', playback: '0'},
            {id: '11', title: '2026-03-05第6-8节', date: '2026-03-05', playback: '1', lecturer: '张三'}
        ])
    })
})

describe('parseSubInfo', () => {
    it('treats code 0 as open and others as closed with a reason', () => {
        expect(parseSubInfo({code: 0})).toEqual({open: true})
        expect(parseSubInfo({code: 1, msg: '视频未到开放时间'})).toEqual({open: false, reason: '视频未到开放时间'})
    })
})

describe('parseTranscript', () => {
    it('normalises segments, sorts by start and drops empty text', () => {
        const segments = parseTranscript({
            code: 0,
            list: [{
                all_content: [
                    {BeginSec: 65, EndSec: 80, Text: ' 今天讲极限 '},
                    {BeginSec: 10, EndSec: 20, Text: '开场'},
                    {BeginSec: 30, Text: '   '}
                ]
            }]
        })
        expect(segments).toEqual([
            {start: 10, end: 20, text: '开场'},
            {start: 65, end: 80, text: '今天讲极限'}
        ])
    })

    it('accepts all_content encoded as JSON text', () => {
        const segments = parseTranscript({
            code: 0,
            list: [{all_content: JSON.stringify([{BeginSec: 1, EndSec: 2, Text: '甲'}])}]
        })
        expect(segments).toEqual([{start: 1, end: 2, text: '甲'}])
    })
})

describe('parsePptIndex', () => {
    it('finds slide image URLs with order and timestamp', () => {
        const slides = parsePptIndex({
            code: 0,
            data: {
                total: 2,
                list: [
                    {pptimgurl: '/ppt/abc/1001.jpg', ppt_time: '00:01:02', ppt_order: 2},
                    {pptimgurl: 'https://icourse.fudan.edu.cn/ppt/abc/1002.jpg', ppt_order: 1}
                ]
            }
        })
        expect(slides).toEqual([
            {order: 1, imageUrl: 'https://icourse.fudan.edu.cn/ppt/abc/1002.jpg'},
            {order: 2, imageUrl: 'https://icourse.fudan.edu.cn/ppt/abc/1001.jpg', at: '00:01:02'}
        ])
    })

    it('reads nested JSON strings and keeps slide text when present', () => {
        const slides = parsePptIndex({
            code: 0,
            data: {
                list: [JSON.stringify({pptimgurl: '//icourse.fudan.edu.cn/ppt/x/5.jpg', ocr_text: '极限的定义'})]
            }
        })
        expect(slides).toHaveLength(1)
        expect(slides[0]).toMatchObject({
            imageUrl: 'https://icourse.fudan.edu.cn/ppt/x/5.jpg',
            text: '极限的定义'
        })
    })

    it('reads the wrapped content JSON with created_sec timestamps', () => {
        const slides = parsePptIndex({
            code: 0,
            list: [
                {
                    content: JSON.stringify({pptimgurl: 'https://icourse.fudan.edu.cn/play/1/ai3/ppt/a/1795152449000.jpg', pptthumb: 'https://icourse.fudan.edu.cn/play/1/ai3/ppt/a/s_1795152449000.jpg'}),
                    course_id: 40515, created_sec: 104, id: 5377448, sub_id: 712118
                }
            ],
            msg: '', total: 1
        })
        expect(slides).toEqual([{order: 1, at: '01:44', seconds: 104, imageUrl: 'https://icourse.fudan.edu.cn/play/1/ai3/ppt/a/1795152449000.jpg'}])
    })

    it('returns an empty list when the platform reports no slides', () => {
        expect(parsePptIndex({code: 0, data: {total: 0, list: []}})).toEqual([])
    })
})
