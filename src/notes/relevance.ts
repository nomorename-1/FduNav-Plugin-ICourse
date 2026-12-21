export const RELEVANCE_THRESHOLD = 0.30
export const RELEVANCE_BAND = 0.05
export const TRANSCRIPT_MIN_RELEVANCE = 0.09

const STOP_CHARS = new Set('的了是在有和就不人都一也到说要去你会着看这那他们个吗呢吧啊及与或而且但因为所如果虽然于之其此该等被把让给从向对比像每各某些又再还只才已经曾正将能可应需必须请咱您啥谁怎么样俩'.split(''))
const STOP_BIGRAMS = new Set('我们 你们 他们 这个 那个 这样 那样 什么 怎么 可以 可能 需要 应该 因为 所以 如果 那么 但是 而且 或者 就是 不是 没有 已经 现在 时候 问题 大家 同学 老师 一个 一些 一点 一样 起来 出来 过来 下来 一下 一起 开始 结束 进行 使用 方法 时间 课程 教学 学习 说明 检查 处理 情况 内容 部分 方式 过程 结果 原因 关系 作用 影响 要求 提供 包括 以及 对于 关于 通过 根据 按照 同时 然后 接着 最后 首先 其次 实际 基本 当然 确实 必须 能够 希望 觉得 认为 知道 看到 听到 告诉 表示 出现 成为 具有 比如 例如 其中 之一 方面 工作 生活 社会 国家 学生 教师 学校 学院 大学 上课 下课 平台 网址 网络 系统 设备 电脑 文件 视频 画面 屏幕 操作 点击 打开 关闭 保存 打印 查看 扫码 关注 提醒 意见 通知 规范 手册 录制 播放 展示 效果 双屏'.split(' '))
const STOP_WORDS = new Set('the and for with that this from have has are was were will would can could not but they you your our their its his her she him them then than when what which who how why where into over under about also such more most some any all each every other only too very just so if as at by in of on or to is it be an we he do no up my me us'.split(' '))

export function relevanceTerms(text: string): Set<string> {
    const set = new Set<string>()
    const cjk = text.replace(/[^\u4e00-\u9fff]/g, '')
    for (let index = 0; index + 1 < cjk.length; index++) {
        const bigram = cjk.slice(index, index + 2)
        if (STOP_CHARS.has(bigram[0]) || STOP_CHARS.has(bigram[1]) || STOP_BIGRAMS.has(bigram)) continue
        set.add(bigram)
    }
    for (const word of text.toLowerCase().match(/[a-z]{3,}/g) || []) if (!STOP_WORDS.has(word)) set.add(word)
    return set
}

export function relevanceScore(text: string, transcriptTerms: Set<string>): number {
    const terms = relevanceTerms(text)
    if (!terms.size) return 0
    let hit = 0
    for (const term of terms) if (transcriptTerms.has(term)) hit++
    return hit / terms.size
}

export function aggregateRelevance(texts: string[], transcript: string): number {
    const terms = relevanceTerms(transcript)
    if (!texts.length || !terms.size) return 0
    let sum = 0
    for (const text of texts) sum += relevanceScore(text, terms)
    return sum / texts.length
}

export function transcriptRelevance(transcript: {text: string}[], visualTexts: string[]): number {
    return aggregateRelevance(transcript.map(segment => segment.text), visualTexts.join(' '))
}
