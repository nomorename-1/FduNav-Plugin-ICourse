export type CourseFamily = '文' | '理' | '工' | '医' | '通识' | '通用'

export interface CourseIdentity {
    title?: string
    college?: string
    code?: string
}

export interface CourseClassification {
    family: CourseFamily
    college: string
    politics: boolean
    basis: string
    confident: boolean
}

interface FamilyRule {
    family: CourseFamily
    pattern: RegExp
}

const GENERAL_COURSE = /实践教育|劳动教育|军训|军事理论|军事技能|国家安全教育|心理健康|体育|足球|篮球|排球|羽毛球|乒乓球|网球|武术|太极拳|游泳|入学教育|健康教育|职业发展|就业指导|美育/

const COLLEGE_RULES: FamilyRule[] = [
    {family: '医', pattern: /基础医学院|临床医学院|公共卫生学院|药学院|护理学院|口腔医学院|中山医院|华山医院|肿瘤医院|妇产科医院|儿科医院|眼耳鼻喉科医院|法医|放射医学|影像医学/},
    {family: '工', pattern: /计算与智能创新学院|计算机科学技术学院|软件学院|信息科学与工程学院|微电子学院|材料科学系|航空航天系|智能机器人与先进制造创新学院|大数据学院|网络空间安全学院|智能材料与未来能源创新学院|未来信息创新学院|生物医学工程与技术创新学院|环境科学与工程系|工程与应用技术研究院|芯片与系统前沿技术研究院|类脑智能科学与技术研究院|光电/},
    {family: '理', pattern: /数学科学学院|数学系|物理学系|现代物理研究所|核科学与技术系|化学系|生命科学学院|大气与海洋科学系|高分子科学系|天文学系|地球物理|统计学|生态/},
    {family: '文', pattern: /中国语言文学系|中文系|外国语言文学学院|外文学院|大学英语教学部|翻译|历史学系|历史地理研究中心|文物与博物馆学系|考古|哲学学院|艺术教育中心|艺术学系|国际文化交流学院|古籍整理研究所|出土文献与古文字研究中心/},
    {family: '文', pattern: /经济学院|管理学院|法学院|国际关系与公共事务学院|社会发展与公共政策学院|社会学系|心理学系|新闻学院|教育学院|高等教育研究所|马克思主义学院|人口研究所|旅游学系|国际问题研究院|美国研究中心|复旦发展研究院/}
]

const CODE_FAMILY: Record<string, CourseFamily> = {
    MATH: '理', PHYS: '理', CHEM: '理', BIOL: '理', STAT: '理', ASTR: '理', ATMO: '理', OCEA: '理',
    CS: '工', COMP: '工', SOFT: '工', ELEN: '工', EENG: '工', COMM: '工', MICR: '工', MATE: '工', MATR: '工',
    MECH: '工', AERO: '工', AUTO: '工', BME: '工', ENVI: '工', DATA: '工', AI: '工', SECU: '工',
    MED: '医', MEDI: '医', CLIN: '医', PHAR: '医', PUBH: '医', NURS: '医', DENT: '医',
    ECON: '文', MGMT: '文', LAWS: '文', LAW: '文', POLI: '文', SOCI: '文', PSYC: '文', JOUR: '文',
    EDUC: '文', PHIL: '文', HIST: '文', CHIN: '文', ENGL: '文', GEEF: '文', LIT: '文', ART: '文'
}

const TITLE_RULES: FamilyRule[] = [
    {family: '工', pattern: /程序设计|数据结构|算法|计算机|操作系统|编译|计算机网络|软件工程|数据库|人工智能|机器学习|深度学习|电路|电子|信号|通信|微电子|材料|机械|自动化|机器人|工程制图|航空航天|工程力学|环境工程|土木|建筑/},
    {family: '医', pattern: /解剖|生理学|病理|药理|内科|外科|诊断学|临床|护理|口腔|卫生|流行病|传染病|法医|中医|医学/},
    {family: '理', pattern: /微积分|线性代数|数学分析|高等数学|概率论|数理统计|数学|数论|拓扑|泛函|抽象代数|常微分|复变|数值分析|物理|化学|生物|遗传|细胞|天文|大气|海洋|生态/},
    {family: '文', pattern: /思想政治|思想道德|马克思主义|毛泽东|习近平|党史|近现代史纲要|形势与政策|中国特色社会主义|语文|文学|历史|哲学|英语|日语|德语|法语|俄语|翻译|写作|经济学|金融|会计|管理|市场营销|法学|宪法|民法|刑法|国际关系|政治学|公共行政|社会学|心理学|新闻|传播|广告|教育学/}
]

export function normalizeCollege(value: string | undefined): string {
    return (value ?? '').trim().replace(/^\d+\s*/, '').trim()
}

export function classifyCourse(identity: CourseIdentity): CourseClassification {
    const college = normalizeCollege(identity.college)
    const title = (identity.title ?? '').trim()
    const code = (identity.code ?? '').trim()
    const politics = /马克思|思想政治|思政|习近平|毛泽东|党史|社会主义|形势与政策|近现代史纲要/.test(college + ' ' + title)

    if (title && GENERAL_COURSE.test(title)) {
        return {family: '通识', college, politics, basis: `课程名称「${title}」属通识/公共基础课`, confident: true}
    }

    const scienceTitle = TITLE_RULES.find(item => item.family === '理')
    if (title && scienceTitle?.pattern.test(title)) {
        return {family: '理', college, politics, basis: `课程名称「${title}」`, confident: true}
    }

    if (college) {
        const rule = COLLEGE_RULES.find(item => item.pattern.test(college))
        if (rule) return {family: rule.family, college, politics, basis: `开课院系「${college}」`, confident: true}
    }

    const prefix = /^([A-Za-z]+)/.exec(code)?.[1]?.toUpperCase() ?? ''
    const codeFamily = prefix ? CODE_FAMILY[prefix] : undefined
    if (codeFamily) return {family: codeFamily, college, politics, basis: `课程代码「${code}」`, confident: !college}

    const titleRule = TITLE_RULES.find(item => item.pattern.test(title))
    if (titleRule) return {family: titleRule.family, college, politics, basis: `课程名称「${title}」`, confident: !college}

    return {
        family: '通用',
        college,
        politics,
        basis: college ? `开课院系「${college}」未匹配到学科类别` : '没有可用的院系或课程代码信息',
        confident: false
    }
}