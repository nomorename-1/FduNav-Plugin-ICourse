export function cleanOcrText(raw: string): string {
    const lines = raw.split(/\r?\n/).map(line => line.replace(/[ \t]+/g, ' ').trim()).filter(Boolean)
    return lines.join('\n').slice(0, 4000)
}
