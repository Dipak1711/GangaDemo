import type { ReportSection } from '@/lib/export/report'

/**
 * Writes the report as an A4 PDF using the built-in Helvetica fonts. Those
 * cover English and Western European text only: other scripts print as "?",
 * and the rupee sign as "Rs.".
 */

export interface PdfHeading {
  title: string
  subtitle: string
  meta: string[]
}

const PAGE = { width: 595, height: 842, margin: 40 }
const CONTENT = PAGE.width - PAGE.margin * 2
const BOTTOM = PAGE.height - 48

type Colour = [number, number, number]
const INK: Colour = [0.07, 0.09, 0.15]
const MUTED: Colour = [0.4, 0.44, 0.52]
const ACCENT: Colour = [0.77, 0.33, 0.11]
const RULE: Colour = [0.86, 0.88, 0.91]
const SHADE: Colour = [0.96, 0.97, 0.98]

/* Character widths (per 1000 units) for codes 32–126, from the standard Helvetica metrics. */
const REGULAR = '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584'.split(',').map(Number)
const BOLD = '278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584'.split(',').map(Number)

/** Characters outside Latin-1 that the font's encoding still has. */
const EXTRA: Record<string, number> = { '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 }

/** Text reduced to what the fonts can draw, one char per byte. */
function encode(value: string): string {
  return Array.from(value.replace(/₹\s?/g, 'Rs. ').replace(/→/g, '->').replace(/\s+/g, ' '))
    .map((ch) => {
      const code = ch.codePointAt(0) as number
      if ((code >= 32 && code < 127) || (code >= 160 && code <= 255)) return ch
      return EXTRA[ch] ? String.fromCharCode(EXTRA[ch]) : '?'
    })
    .join('')
}

/** False when the text uses a script the PDF fonts can't draw. */
export const canPrint = (value: string) => encode(value).split('?').length === value.split('?').length

function widthOf(encoded: string, size: number, bold: boolean): number {
  const table = bold ? BOLD : REGULAR
  let units = 0
  for (let i = 0; i < encoded.length; i++) units += table[encoded.charCodeAt(i) - 32] ?? 556
  return (units * size) / 1000
}

/** Break into lines that fit, splitting words (emails, links) that are wider than the column. */
function wrap(value: string, width: number, size: number, bold = false): string[] {
  const lines: string[] = []
  let line = ''
  for (let word of encode(value).split(' ')) {
    const candidate = line ? `${line} ${word}` : word
    if (widthOf(candidate, size, bold) <= width) {
      line = candidate
      continue
    }
    if (line) lines.push(line)
    while (widthOf(word, size, bold) > width && word.length > 1) {
      let cut = word.length - 1
      while (cut > 1 && widthOf(word.slice(0, cut), size, bold) > width) cut--
      lines.push(word.slice(0, cut))
      word = word.slice(cut)
    }
    line = word
  }
  lines.push(line)
  return lines
}

/** A PDF string literal, kept pure ASCII so byte offsets equal string lengths. */
const literal = (encoded: string) =>
  `(${encoded.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, (c) => `\\${c.charCodeAt(0).toString(8).padStart(3, '0')}`)})`

class Layout {
  pages: string[][] = [[]]
  /** Distance from the top of the current page. */
  y = PAGE.margin

  private get ops() {
    return this.pages[this.pages.length - 1]
  }

  newPage() {
    this.pages.push([])
    this.y = PAGE.margin
  }

  /** Start a new page unless `height` still fits on this one. */
  need(height: number): boolean {
    if (this.y + height <= BOTTOM) return false
    this.newPage()
    return true
  }

  text(encoded: string, x: number, top: number, size: number, colour: Colour = INK, bold = false, page = this.ops) {
    page.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${colour.join(' ')} rg ${x.toFixed(2)} ${(PAGE.height - top - size * 0.8).toFixed(2)} Td ${literal(encoded)} Tj ET`)
  }

  rect(x: number, top: number, width: number, height: number, colour: Colour) {
    this.ops.push(`${colour.join(' ')} rg ${x.toFixed(2)} ${(PAGE.height - top - height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`)
  }
}

function drawHeading(l: Layout, heading: PdfHeading) {
  const metaWidth = 150
  l.rect(PAGE.margin, l.y, 4, 34, ACCENT)
  let top = l.y
  for (const line of wrap(heading.title, CONTENT - metaWidth - 14, 17, true)) {
    l.text(line, PAGE.margin + 14, top, 17, INK, true)
    top += 21
  }
  for (const line of wrap(heading.subtitle, CONTENT - metaWidth - 14, 9)) {
    l.text(line, PAGE.margin + 14, top, 9, MUTED)
    top += 12
  }
  heading.meta.forEach((value, i) => {
    const line = encode(value)
    const size = i === 0 ? 10 : 8.5
    l.text(line, PAGE.width - PAGE.margin - widthOf(line, size, i === 0), l.y + i * 13, size, i === 0 ? ACCENT : MUTED, i === 0)
  })
  l.y = Math.max(top, l.y + heading.meta.length * 13) + 10
  l.rect(PAGE.margin, l.y, CONTENT, 1.2, ACCENT)
  l.y += 8
}

function drawTitle(l: Layout, title: string) {
  l.text(encode(title.toUpperCase()), PAGE.margin, l.y, 9.5, ACCENT, true)
  l.y += 15
  l.rect(PAGE.margin, l.y, CONTENT, 0.6, RULE)
  l.y += 5
}

/** Label and value pairs, two to a row. */
function drawFields(l: Layout, section: ReportSection) {
  const column = CONTENT / 2
  const labelWidth = 92
  for (let i = 0; i < section.rows.length; i += 2) {
    const cells = section.rows.slice(i, i + 2).map(([label, value]) => ({
      label: wrap(String(label), labelWidth - 6, 8.5),
      value: wrap(String(value), column - labelWidth - 12, 9),
    }))
    const height = Math.max(...cells.map((c) => Math.max(c.label.length, c.value.length))) * 11.5 + 4
    l.need(height)
    cells.forEach((cell, side) => {
      const x = PAGE.margin + side * column
      cell.label.forEach((line, n) => l.text(line, x, l.y + n * 11.5 + 0.4, 8.5, MUTED))
      cell.value.forEach((line, n) => l.text(line, x + labelWidth, l.y + n * 11.5, 9, INK))
    })
    l.y += height
  }
}

function drawTable(l: Layout, section: ReportSection) {
  const weights = section.widths ?? section.columns.map(() => 1)
  const total = weights.reduce((a, b) => a + b, 0)
  const widths = weights.map((w) => (w / total) * CONTENT)
  const xs = widths.map((_, i) => PAGE.margin + widths.slice(0, i).reduce((a, b) => a + b, 0))
  const PAD = 4
  const LINE = 10

  const row = (cells: Array<string | number>, header: boolean) => {
    const lines = cells.map((v, i) => wrap(String(v), widths[i] - PAD * 2, 8, header))
    return { lines, height: Math.max(...lines.map((x) => x.length)) * LINE + 6 }
  }
  const paint = ({ lines, height }: ReturnType<typeof row>, header: boolean) => {
    if (header) l.rect(PAGE.margin, l.y, CONTENT, height, SHADE)
    lines.forEach((cell, i) => cell.forEach((line, n) => l.text(line, xs[i] + PAD, l.y + 3.5 + n * LINE, 8, header ? MUTED : INK, header)))
    l.y += height
    l.rect(PAGE.margin, l.y, CONTENT, 0.4, RULE)
  }

  const head = row(section.columns, true)
  paint(head, true)
  for (const values of section.rows) {
    const body = row(values, false)
    // The header is repeated when a table runs onto the next page.
    if (l.need(body.height)) paint(head, true)
    paint(body, false)
  }
}

function serialise(pages: string[][]): Blob {
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '', // page tree, filled in below
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ]
  const kids: string[] = []
  for (const ops of pages) {
    const stream = ops.join('\n')
    const pageId = objects.length + 1
    kids.push(`${pageId} 0 R`)
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`)
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`

  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new Blob([out], { type: 'application/pdf' })
}

/** `totalPages` is larger than the report itself when more pages are added after it. */
export function buildPdf(heading: PdfHeading, sections: ReportSection[], totalPages?: number): { blob: Blob; pages: number } {
  const l = new Layout()
  drawHeading(l, heading)
  for (const section of sections) {
    l.y += 10
    // Keep a heading together with at least its first rows.
    l.need(70)
    drawTitle(l, section.title)
    if (section.rows.length === 0) {
      l.text('Nothing recorded.', PAGE.margin, l.y, 8.5, MUTED)
      l.y += 14
    } else if (section.layout === 'fields') drawFields(l, section)
    else drawTable(l, section)
  }
  l.pages.forEach((page, i) => {
    const number = `Page ${i + 1} of ${totalPages ?? l.pages.length}`
    l.text(encode(heading.title), PAGE.margin, PAGE.height - 30, 7.5, MUTED, false, page)
    l.text(number, PAGE.width - PAGE.margin - widthOf(number, 7.5, false), PAGE.height - 30, 7.5, MUTED, false, page)
  })
  return { blob: serialise(l.pages), pages: l.pages.length }
}
