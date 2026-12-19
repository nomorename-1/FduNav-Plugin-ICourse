import {describe, expect, it} from 'vitest'
import {classifyCourse, type CourseClassification} from '../src/notes/classify'
import {mapMessages, reduceMessages} from '../src/notes/prompts'

function cls(family: CourseClassification['family'], college: string, politics = false): CourseClassification {
    return {family, college, politics, basis: '', confident: true}
}

describe('classifyCourse', () => {
    it('maps platform department names to 文/理/工/医', () => {
        expect(classifyCourse({college: '001 马克思主义学院'})).toMatchObject({family: '文', college: '马克思主义学院', politics: true, confident: true})
        expect(classifyCourse({college: '004 大学英语教学部'}).family).toBe('文')
        expect(classifyCourse({college: '014 历史学系'}).family).toBe('文')
        expect(classifyCourse({college: '305 计算与智能创新学院'})).toMatchObject({family: '工', college: '计算与智能创新学院'})
        expect(classifyCourse({college: '307 智能机器人与先进制造创新学院'}).family).toBe('工')
        expect(classifyCourse({college: '数学科学学院'}).family).toBe('理')
        expect(classifyCourse({college: '基础医学院'}).family).toBe('医')
        expect(classifyCourse({college: '公共卫生学院'}).family).toBe('医')
    })

    it('falls back to course code, then title, then 通用', () => {
        expect(classifyCourse({code: 'MATH10026.14'})).toMatchObject({family: '理', basis: '课程代码「MATH10026.14」'})
        expect(classifyCourse({code: 'CS10004.18'}).family).toBe('工')
        expect(classifyCourse({title: '习近平新时代中国特色社会主义思想概论'})).toMatchObject({family: '文', politics: true})
        expect(classifyCourse({title: '微积分AⅠ'}).family).toBe('理')
        expect(classifyCourse({}).family).toBe('通用')
        expect(classifyCourse({college: '某某学院'}).family).toBe('通用')
    })
})

describe('note strategy follows the classification', () => {
    it('uses 文科 sections (no 定理/例题) for 思政 course', () => {
        const wen = cls('文', '马克思主义学院', true)
        const reduce = reduceMessages('讲次', '提纲', 'zh', wen).map(item => item.content).join('\n')
        expect(reduce).toContain('核心概念与观点')
        expect(reduce).toContain('论证脉络与逻辑框架')
        expect(reduce).toContain('考点与答题要点')
        expect(reduce).not.toContain('定理与公式')
        expect(reduce).toContain('思政课程')
        const map = mapMessages(1, 2, '素材', '讲次', 'zh', wen).map(item => item.content).join('\n')
        expect(map).toContain('文科')
        expect(map).toContain('不要套用定理/公式/例题')
        expect(map).not.toContain('推导步骤')
    })

    it('keeps 理科 / 工科 / 医科 / 通用 sections distinct', () => {
        const li = reduceMessages('讲次', '提纲', 'zh', cls('理', '数学科学学院')).map(item => item.content).join('\n')
        expect(li).toContain('定理与公式（含推导过程）')
        expect(li).toContain('例题与解题步骤')
        const gong = reduceMessages('讲次', '提纲', 'zh', cls('工', '计算与智能创新学院')).map(item => item.content).join('\n')
        expect(gong).toContain('方法·流程·设计步骤')
        expect(gong).toContain('工程应用与实例')
        const yi = reduceMessages('讲次', '提纲', 'zh', cls('医', '基础医学院')).map(item => item.content).join('\n')
        expect(yi).toContain('诊断与鉴别')
        expect(yi).toContain('临床表现与处理')
        const general = reduceMessages('讲次', '提纲').map(item => item.content).join('\n')
        expect(general).toContain('主要内容与要点')
        expect(general).toContain('未判定学科')
    })
})
