const BLOCK_START = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|`{3,}|~{3,}|([-*_])(?:[ \t]*\1){2,}[ \t\r]*$)/
const PROSE_CJK = /[\u4e00-\u9fff]/
const TEXT_WRAPPERS = new Set(['text', 'textrm', 'textbf', 'textit', 'textsf', 'texttt', 'mbox', 'hbox'])

function lineStart(text: string, index: number): number {
    return text.lastIndexOf('\n', index - 1) + 1
}

function lineEnd(text: string, index: number): number {
    const end = text.indexOf('\n', index)
    return end === -1 ? text.length : end
}

function isBlankLine(line: string): boolean {
    return /^[ \t\r]*$/.test(line)
}

function isBlockStartLine(line: string): boolean {
    return BLOCK_START.test(line)
}

function backtickEnd(text: string, index: number): number {
    let size = 0
    while (text[index + size] === '`') size++
    let cursor = index + size
    while (cursor < text.length) {
        if (text[cursor] !== '`') {
            cursor++
            continue
        }
        let run = 0
        while (text[cursor + run] === '`') run++
        if (run === size) return cursor + run
        cursor += run
    }
    return -1
}

function skipBackticks(text: string, index: number): number {
    const end = backtickEnd(text, index)
    if (end !== -1) return end
    let run = 0
    while (text[index + run] === '`') run++
    return index + run
}

function fenceEnd(text: string, index: number): number {
    const end = lineEnd(text, index)
    const match = /^ {0,3}(`{3,}|~{3,})/.exec(text.slice(index, end))
    if (!match) return -1
    const fence = match[1]
    const close = new RegExp('^ {0,3}' + (fence[0] === '`' ? '`' : '~') + '{' + fence.length + ',}[ \\t\\r]*$')
    let cursor = end >= text.length ? text.length : end + 1
    while (cursor < text.length) {
        const stop = lineEnd(text, cursor)
        if (close.test(text.slice(cursor, stop))) return stop >= text.length ? stop : stop + 1
        cursor = stop >= text.length ? text.length : stop + 1
    }
    return text.length
}

function hasStrayDollar(content: string): boolean {
    let j = 0
    while (j < content.length) {
        const ch = content[j]
        if (ch === '\\') {
            j += 2
            continue
        }
        if (ch === '$') {
            let run = 0
            while (content[j + run] === '$') run++
            if (run !== 2) return true
            j += run
            continue
        }
        j++
    }
    return false
}

function hasProseCjk(content: string): boolean {
    let j = 0
    while (j < content.length) {
        const ch = content[j]
        if (ch === '\\') {
            let end = j + 1
            while (end < content.length && /[a-zA-Z]/.test(content[end])) end++
            const name = content.slice(j + 1, end)
            if (TEXT_WRAPPERS.has(name) && content[end] === '{') {
                let depth = 0
                let cursor = end
                while (cursor < content.length) {
                    if (content[cursor] === '\\') {
                        cursor += 2
                        continue
                    }
                    if (content[cursor] === '{') depth++
                    else if (content[cursor] === '}') {
                        depth--
                        if (depth === 0) {
                            cursor++
                            break
                        }
                    }
                    cursor++
                }
                j = cursor
                continue
            }
            j = end > j + 1 ? end : j + 2
            continue
        }
        if (PROSE_CJK.test(ch)) return true
        j++
    }
    return false
}

function looksLikeMath(content: string): boolean {
    if (content.trim() === '') return false
    if (hasStrayDollar(content)) return false
    return !hasProseCjk(content)
}

function findSingleClose(text: string, from: number): number {
    const limit = lineEnd(text, from)
    let j = from
    while (j < limit) {
        const ch = text[j]
        if (ch === '\\') {
            j += 2
            continue
        }
        if (ch === '`') {
            j = skipBackticks(text, j)
            continue
        }
        if (ch === '$') {
            let run = 0
            while (text[j + run] === '$') run++
            if (run === 1) return j
            j += run
            continue
        }
        j++
    }
    return -1
}

function findDoubleClose(text: string, from: number): number {
    const n = text.length
    let j = from
    while (j < n) {
        const ch = text[j]
        if (ch === '\\') {
            j += 2
            continue
        }
        if (ch === '`') {
            j = skipBackticks(text, j)
            continue
        }
        if (ch === '$') {
            let run = 0
            while (text[j + run] === '$') run++
            if (run >= 2) return j
            j += run
            continue
        }
        if (ch === '\n') {
            const nextStart = j + 1
            const line = text.slice(nextStart, lineEnd(text, nextStart))
            if (isBlankLine(line) || isBlockStartLine(line)) return -1
        }
        j++
    }
    return -1
}

function findFenceClose(text: string, from: number): number {
    const n = text.length
    let cursor = from
    while (cursor < n) {
        const stop = lineEnd(text, cursor)
        const line = text.slice(cursor, stop)
        if (/^[ \t]*\$\$+[ \t\r]*$/.test(line)) return cursor + line.indexOf('$')
        if (isBlankLine(line) || isBlockStartLine(line)) return -1
        if (stop >= n) break
        cursor = stop + 1
    }
    return -1
}

function findBracketClose(text: string, from: number): number {
    const n = text.length
    let j = from
    while (j < n) {
        const ch = text[j]
        if (ch === '\\') {
            if (text[j + 1] === ']') return j
            j += 2
            continue
        }
        if (ch === '`') {
            j = skipBackticks(text, j)
            continue
        }
        if (ch === '\n') {
            const nextStart = j + 1
            const line = text.slice(nextStart, lineEnd(text, nextStart))
            if (isBlankLine(line) || isBlockStartLine(line)) return -1
        }
        j++
    }
    return -1
}

function findParenClose(text: string, from: number): number {
    const limit = lineEnd(text, from)
    let j = from
    while (j < limit) {
        const ch = text[j]
        if (ch === '\\') {
            if (text[j + 1] === ')') return j
            j += 2
            continue
        }
        if (ch === '`') {
            j = skipBackticks(text, j)
            continue
        }
        j++
    }
    return -1
}

function blankLineBefore(value: string): string {
    const trimmed = value.replace(/[ \t]+$/, '')
    if (trimmed.length === 0) return ''
    if (!trimmed.endsWith('\n')) return trimmed + '\n\n'
    if (!trimmed.endsWith('\n\n')) return trimmed + '\n'
    return trimmed
}

function blockIndent(prefix: string): string {
    const leading = /^[ \t]*/.exec(prefix)![0]
    const rest = prefix.slice(leading.length)
    const marker = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/.exec(rest)
    return leading + (marker ? ' '.repeat(marker[0].length) : '')
}

function formatDisplayBlock(content: string, indent: string): string {
    const lines = content
        .split('\n')
        .map(line => indent !== '' && line.startsWith(indent) ? line.slice(indent.length) : line)
        .join('\n')
        .trim()
        .split('\n')
    return indent + '$$\n' + lines.map(line => indent + line).join('\n') + '\n' + indent + '$$'
}

function placeBlock(out: string, content: string, text: string, after: number, indent: string): {out: string; index: number} {
    const next = blankLineBefore(out) + formatDisplayBlock(content, indent)
    let cursor = after
    while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t' || text[cursor] === '\r')) cursor++
    if (cursor >= text.length) return {out: next, index: cursor}
    if (text[cursor] !== '\n') return {out: next + '\n\n', index: cursor}
    while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t' || text[cursor] === '\r' || text[cursor] === '\n')) cursor++
    if (cursor >= text.length) return {out: next, index: cursor}
    return {out: next + '\n\n', index: cursor}
}

export function normalizeNoteMarkdown(markdown: string): string {
    const text = markdown
    const n = text.length
    let out = ''
    let i = 0

    while (i < n) {
        if (i === lineStart(text, i)) {
            const end = fenceEnd(text, i)
            if (end !== -1) {
                out += text.slice(i, end)
                i = end
                continue
            }
        }

        const ch = text[i]

        if (ch === '`') {
            const end = backtickEnd(text, i)
            if (end === -1) {
                let run = 0
                while (text[i + run] === '`') run++
                out += text.slice(i, i + run)
                i += run
            } else {
                out += text.slice(i, end)
                i = end
            }
            continue
        }

        if (ch === '\\') {
            const next = text[i + 1]
            if (next === '[') {
                const close = findBracketClose(text, i + 2)
                if (close !== -1) {
                    const content = text.slice(i + 2, close)
                    if (content.trim() !== '') {
                        const before = text.slice(lineStart(text, i), i)
                        const after = text.slice(close + 2, lineEnd(text, close))
                        if (/^[ \t]*$/.test(before) && /^[ \t\r]*$/.test(after)) {
                            out = out.slice(0, out.length - before.length) + formatDisplayBlock(content, before)
                            i = close + 2
                        } else {
                            const placed = placeBlock(out, content, text, close + 2, blockIndent(before))
                            out = placed.out
                            i = placed.index
                        }
                        continue
                    }
                }
                out += '\\['
                i += 2
                continue
            }
            if (next === '(') {
                const close = findParenClose(text, i + 2)
                if (close !== -1) {
                    const content = text.slice(i + 2, close)
                    if (content.trim() !== '') {
                        out += '$' + content + '$'
                        i = close + 2
                        continue
                    }
                }
                out += '\\('
                i += 2
                continue
            }
            if (next === undefined) {
                out += ch
                i += 1
            } else {
                out += ch + next
                i += 2
            }
            continue
        }

        if (ch === '$') {
            let run = 0
            while (text[i + run] === '$') run++
            if (run === 1) {
                const close = findSingleClose(text, i + 1)
                if (close !== -1) {
                    out += text.slice(i, close + 1)
                    i = close + 1
                } else {
                    out += '\\$'
                    i += 1
                }
                continue
            }
            if (run > 2) {
                out += '\\$'.repeat(run)
                i += run
                continue
            }
            const atLineStart = /^[ \t]*$/.test(text.slice(lineStart(text, i), i))
            const openerEnd = lineEnd(text, i)
            const fenced = atLineStart && /^[ \t\r]*$/.test(text.slice(i + 2, openerEnd))
            const close = fenced
                ? findFenceClose(text, openerEnd + 1)
                : findDoubleClose(text, i + 2)
            if (close === -1) {
                out += '\\$\\$'
                i += 2
                continue
            }
            const content = text.slice(i + 2, close)
            if (content.trim() === '' || (!fenced && !looksLikeMath(content))) {
                out += '\\$\\$'
                i += 2
                continue
            }
            const before = text.slice(lineStart(text, i), i)
            const after = text.slice(close + 2, lineEnd(text, close))
            if (/^[ \t]*$/.test(before) && /^[ \t\r]*$/.test(after)) {
                out = out.slice(0, out.length - before.length) + formatDisplayBlock(content, before)
                i = close + 2
                continue
            }
            const placed = placeBlock(out, content, text, close + 2, blockIndent(before))
            out = placed.out
            i = placed.index
            continue
        }

        out += ch
        i++
    }

    return out
}
