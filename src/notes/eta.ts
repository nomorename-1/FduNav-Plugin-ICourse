export function formatEta(ms: number): string {
    if (!Number.isFinite(ms) || ms <= 0) return ''
    const seconds = Math.ceil(ms / 1000)
    if (seconds < 5) return '几秒'
    if (seconds < 60) return `${seconds} 秒`
    const minutes = Math.floor(seconds / 60)
    const rest = seconds % 60
    return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`
}

export function estimateRemaining(unitMs: number, done: number, total: number, tailMs = 0): number | null {
    if (!(total > done)) return tailMs > 0 ? tailMs : null
    if (done <= 0) return unitMs > 0 ? unitMs * total + tailMs : (tailMs > 0 ? tailMs : null)
    return Math.max(0, unitMs * (total - done)) + tailMs
}
