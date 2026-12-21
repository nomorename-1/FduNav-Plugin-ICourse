import {describe, expect, it} from 'vitest'
import {normalizeNoteMarkdown} from '../src/notes/markdown'

const SAMPLE = [
    '利用 Lipschitz 条件：',
    '\\le C\\int_{x_0}^{x}|y_n(t)-y_{n-1}(t)|\\,dt.$$ 在区间 $[x_0,b]$ 上进一步得 $$\\displaystyle \\boxed{\\|y_{n+1}-y_n\\|_\\infty \\le C(b-x_0)\\|y_n-y_{n-1}\\|_\\infty.}$$ （视频帧 28:23、33:47） 压缩条件： $$\\displaystyle \\boxed{C(b-x_0)<1}$$',
    '### 4. 一致收敛与极限满足积分方程',
    '先证 $\\{y_n\\}$ 为 Cauchy 列：对任意 $\\varepsilon>0$，存在 $N$，当 $n,m\\ge N$ 时 $$\\displaystyle \\|y_n-y_m\\|_\\infty<\\varepsilon.$$ 于是对任意 $x$，$$\\|y_n(x)-y_m(x)\\|\\le\\|y_n-y_m\\|_\\infty<\\varepsilon.$$'
].join('\n')

function assertNoInlineDisplay(value: string): void {
    let fenced = false
    for (const line of value.split('\n')) {
        if (/^ {0,3}(`{3,}|~{3,})/.test(line)) {
            fenced = !fenced
            continue
        }
        if (fenced) continue
        const stripped = line.replace(/\\\$/g, '')
        if (stripped.includes('$$')) expect(line).toBe('$$')
        const singles = stripped.replace(/\$\$/g, '').split('$').length - 1
        expect(singles % 2).toBe(0)
    }
}

describe('normalizeNoteMarkdown', () => {
    it('keeps the heading intact on the screenshot-shaped sample and never lets math cross blocks', () => {
        const output = normalizeNoteMarkdown(SAMPLE)
        expect(output.split('\n')).toContain('### 4. 一致收敛与极限满足积分方程')
        expect(output).toContain('dt.\\$\\$ 在区间 $[x_0,b]$ 上进一步得')
        expect(output).toContain('\n\n$$\n\\displaystyle \\boxed{C(b-x_0)<1}\n$$\n\n### 4. 一致收敛与极限满足积分方程\n')
        expect(output).toContain('$$\n\\|y_n(x)-y_m(x)\\|\\le\\|y_n-y_m\\|_\\infty<\\varepsilon.\n$$')
        expect(output).not.toContain('\\boxed{\\|y_{n+1}-y_n\\|_\\infty \\le C(b-x_0)\\|y_n-y_{n-1}\\|_\\infty.}$$ （视频帧 28:23、33:47） 压缩条件： $$')
        assertNoInlineDisplay(output)
    })

    it('splits sentence-level display math into its own paragraph', () => {
        expect(normalizeNoteMarkdown('前文 $$a+b$$ 后文')).toBe('前文\n\n$$\na+b\n$$\n\n后文')
        expect(normalizeNoteMarkdown('$$a+b$$ 后文')).toBe('$$\na+b\n$$\n\n后文')
        expect(normalizeNoteMarkdown('前文 $$a+b$$')).toBe('前文\n\n$$\na+b\n$$')
        expect(normalizeNoteMarkdown('前文\n\n$$\na+b\n$$\n\n后文')).toBe('前文\n\n$$\na+b\n$$\n\n后文')
        expect(normalizeNoteMarkdown('结论：$$ x $$ 结束')).toBe('结论：\n\n$$\nx\n$$\n\n结束')
        expect(normalizeNoteMarkdown('结论：$$ \\text{当 } x>0 $$ 结束')).toBe('结论：\n\n$$\n\\text{当 } x>0\n$$\n\n结束')
    })

    it('keeps lines starting with list-like markers inside display math', () => {
        const block = ['$$', '\\begin{aligned}', 'a &= b \\\\', '- c &= d', '\\end{aligned}', '$$'].join('\n')
        expect(normalizeNoteMarkdown(block)).toBe(block)
        const inline = '推导 $$\\begin{aligned}\na &= b \\\\\n- c &= d\n\\end{aligned}$$ 完成'
        expect(normalizeNoteMarkdown(inline)).toBe('推导\n\n$$\n\\begin{aligned}\na &= b \\\\\n- c &= d\n\\end{aligned}\n$$\n\n完成')
    })

    it('splits adjacent display math blocks', () => {
        expect(normalizeNoteMarkdown('$$a$$$$b$$')).toBe('$$\na\n$$\n\n$$\nb\n$$')
        expect(normalizeNoteMarkdown('前文 $$a$$$$b$$ 后文')).toBe('前文\n\n$$\na\n$$\n\n$$\nb\n$$\n\n后文')
        expect(normalizeNoteMarkdown('结论：$$a$$$$b$$')).toBe('结论：\n\n$$\na\n$$\n\n$$\nb\n$$')
    })

    it('escapes unmatched single dollar delimiters', () => {
        expect(normalizeNoteMarkdown('价格 $5 元')).toBe('价格 \\$5 元')
        expect(normalizeNoteMarkdown('a $x b')).toBe('a \\$x b')
        expect(normalizeNoteMarkdown('合法 $x$ 与 $y$')).toBe('合法 $x$ 与 $y$')
        expect(normalizeNoteMarkdown('跨行 $x\n下一段 $y$')).toBe('跨行 \\$x\n下一段 $y$')
    })

    it('escapes unmatched display delimiters without crossing following markdown blocks', () => {
        expect(normalizeNoteMarkdown('前文 $$\nx')).toBe('前文 \\$\\$\nx')
        expect(normalizeNoteMarkdown('正文\n\n$$\nx + y\n')).toBe('正文\n\n\\$\\$\nx + y\n')
        expect(normalizeNoteMarkdown('$$\nx\n### 标题\n$$')).toBe('\\$\\$\nx\n### 标题\n\\$\\$')
        expect(normalizeNoteMarkdown('前文 $$x\n- 列表项\n\n后文 $$y$$')).toBe('前文 \\$\\$x\n- 列表项\n\n后文\n\n$$\ny\n$$')
        expect(normalizeNoteMarkdown('前文 $$x\n- 列表项\n后文 $$y$$')).toBe('前文 \\$\\$x\n- 列表项\n后文\n\n$$\ny\n$$')
        expect(normalizeNoteMarkdown('前文 $$\nx\n\n后文 $$y$$')).toBe('前文 \\$\\$\nx\n\n后文\n\n$$\ny\n$$')
    })

    it('leaves fenced code, inline code and escaped dollars untouched', () => {
        const fenced = '```\n$x$ $$y$$ \\$z\n```'
        expect(normalizeNoteMarkdown(fenced)).toBe(fenced)
        const tilde = '~~~\n$x$ $$y$$\n~~~'
        expect(normalizeNoteMarkdown(tilde)).toBe(tilde)
        expect(normalizeNoteMarkdown(fenced + '\n正文 $$x$$ 尾')).toBe(fenced + '\n正文\n\n$$\nx\n$$\n\n尾')
        const inline = '行内 `$x$` 与 ``$$y$$`` 保持'
        expect(normalizeNoteMarkdown(inline)).toBe(inline)
        expect(normalizeNoteMarkdown('转义 \\$x\\$ 不动')).toBe('转义 \\$x\\$ 不动')
        expect(normalizeNoteMarkdown('代码 `\\$x` 与文本 $$a$$')).toBe('代码 `\\$x` 与文本\n\n$$\na\n$$')
    })

    it('converts LaTeX bracket and paren delimiters outside code', () => {
        expect(normalizeNoteMarkdown('推导：\\[x^2\\] 完成')).toBe('推导：\n\n$$\nx^2\n$$\n\n完成')
        expect(normalizeNoteMarkdown('行内 \\(a+b\\) 结束')).toBe('行内 $a+b$ 结束')
        const alignedIn = ['\\[', '\\begin{aligned}', 'a &= b \\\\', 'c &= d', '\\end{aligned}', '\\]'].join('\n')
        const alignedOut = ['$$', '\\begin{aligned}', 'a &= b \\\\', 'c &= d', '\\end{aligned}', '$$'].join('\n')
        expect(normalizeNoteMarkdown(alignedIn)).toBe(alignedOut)
        const inCode = '`行内 \\(x\\)\\[y\\]`'
        expect(normalizeNoteMarkdown(inCode)).toBe(inCode)
    })

    it('keeps valid markdown untouched', () => {
        const markdown = '# 标题\n\n- 列表项 $x^2$\n- 第二项\n\n| 列 | 值 |\n| --- | --- |\n| a | $y$ |\n\n[链接](https://example.com/a_b)\n\n> 引用 $z$\n'
        expect(normalizeNoteMarkdown(markdown)).toBe(markdown)
    })

    it('keeps the indent of a display math block nested in a list item', () => {
        const input = [
            '- 最大值范数：对定义在 $D$（或 $T$）上的有界函数，',
            '  ',
            '  $$\\|f\\|_\\infty=\\sup_{x\\in D}|f(x)|.$$',
            '  ',
            '  （视频帧）',
            '- Lipschitz 条件：存在常数 $C$，使 $|f(x,y_1)-f(x,y_2)|\\le C|y_1-y_2|$；'
        ].join('\n')
        const expected = [
            '- 最大值范数：对定义在 $D$（或 $T$）上的有界函数，',
            '  ',
            '  $$',
            '  \\|f\\|_\\infty=\\sup_{x\\in D}|f(x)|.',
            '  $$',
            '  ',
            '  （视频帧）',
            '- Lipschitz 条件：存在常数 $C$，使 $|f(x,y_1)-f(x,y_2)|\\le C|y_1-y_2|$；'
        ].join('\n')
        expect(normalizeNoteMarkdown(input)).toBe(expected)
    })

    it('indents a display math block split out of a list item sentence', () => {
        expect(normalizeNoteMarkdown('- 项 $$x+1$$ 尾')).toBe('- 项\n\n  $$\n  x+1\n  $$\n\n尾')
        expect(normalizeNoteMarkdown('  - 项 $$x+1$$ 尾')).toBe('  - 项\n\n    $$\n    x+1\n    $$\n\n尾')
    })

    it('indents LaTeX bracket display math converted on an indented line', () => {
        expect(normalizeNoteMarkdown('  \\[x^2\\]')).toBe('  $$\n  x^2\n  $$')
        const alignedIn = ['  \\[', '  \\begin{aligned}', '  a &= b \\\\', '  \\end{aligned}', '  \\]'].join('\n')
        const alignedOut = ['  $$', '  \\begin{aligned}', '  a &= b \\\\', '  \\end{aligned}', '  $$'].join('\n')
        expect(normalizeNoteMarkdown(alignedIn)).toBe(alignedOut)
    })

    it('is idempotent', () => {
        const samples = [
            SAMPLE,
            '前文 $$a+b$$ 后文',
            '价格 $5 元',
            '前文 $$\nx',
            '$$\nx\n### 标题\n$$',
            '推导：\\[x^2\\] 完成',
            '行内 \\(a+b\\) 结束',
            '```\n$$raw\n```\n正文 $$x$$ 尾',
            '结论：$$ x $$ 结束',
            ['$$', '\\begin{aligned}', 'a &= b \\\\', '- c &= d', '\\end{aligned}', '$$'].join('\n'),
            '$$a$$$$b$$',
            '前文 $$x\n- 列表项\n后文 $$y$$',
            [
                '- 最大值范数：对定义在 $D$（或 $T$）上的有界函数，',
                '  ',
                '  $$\\|f\\|_\\infty=\\sup_{x\\in D}|f(x)|.$$',
                '  ',
                '  （视频帧）',
                '- Lipschitz 条件：存在常数 $C$，使 $|f(x,y_1)-f(x,y_2)|\\le C|y_1-y_2|$；'
            ].join('\n'),
            '- 项 $$x+1$$ 尾',
            '  - 项 $$x+1$$ 尾',
            '  \\[x^2\\]',
            ['  \\[', '  \\begin{aligned}', '  a &= b \\\\', '  \\end{aligned}', '  \\]'].join('\n'),
            '  $$\n  x\n  $$'
        ]
        for (const sample of samples) {
            const once = normalizeNoteMarkdown(sample)
            expect(normalizeNoteMarkdown(once)).toBe(once)
        }
    })
})
