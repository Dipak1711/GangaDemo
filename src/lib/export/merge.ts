import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib'
import { loadFile } from '@/lib/fileStore'
import type { ReportDocument } from '@/lib/export/report'

/**
 * Puts the uploaded documents after the profile pages, inside the same PDF.
 * PDF files keep their own pages; JPG and PNG images get an A4 page each.
 * Every added page carries a strip saying what it is and whose it is.
 */

const A4 = { width: 595, height: 842, margin: 40 }
/** Height of the label strip. */
const STRIP = 22
/** Longest side of a photo, enough for a sharp A4 print. */
const MAX_PIXELS = 2400

type Source = { pdf: PDFDocument } | { image: Uint8Array; kind: 'jpg' | 'png' }

export interface Prepared {
  item: ReportDocument
  /** Pages this document adds; absent when it could not be included. */
  source?: Source
  pages: number
  /** Why it was left out. */
  problem?: string
}

/** Told apart by the first bytes, not the file name, which can be wrong. */
function kindOf(data: Uint8Array): 'pdf' | 'jpg' | 'png' | null {
  const start = (...bytes: number[]) => bytes.every((b, i) => data[i] === b)
  if (start(0x25, 0x50, 0x44, 0x46)) return 'pdf'
  if (start(0xff, 0xd8, 0xff)) return 'jpg'
  if (start(0x89, 0x50, 0x4e, 0x47)) return 'png'
  return null
}

/** Redraws a photo the right way up (phones store rotation separately) and no larger than needed. */
async function uprightJpeg(blob: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  const scale = Math.min(1, MAX_PIXELS / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
  if (!out) throw new Error('image')
  return new Uint8Array(await out.arrayBuffer())
}

/** Adds one document's pages to the end of `out`. */
async function place(out: PDFDocument, source: Source): Promise<PDFPage[]> {
  const added: PDFPage[] = []
  if ('pdf' in source) {
    for (const page of await out.copyPages(source.pdf, source.pdf.getPageIndices())) added.push(out.addPage(page))
  } else {
    const image = await (source.kind === 'jpg' ? out.embedJpg(source.image) : out.embedPng(source.image))
    const page = out.addPage([A4.width, A4.height - STRIP])
    const room = { width: A4.width - A4.margin * 2, height: A4.height - STRIP - A4.margin * 2 }
    const scale = Math.min(room.width / image.width, room.height / image.height, 1.5)
    const width = image.width * scale
    const height = image.height * scale
    page.drawImage(image, { x: (A4.width - width) / 2, y: A4.height - STRIP - A4.margin - height, width, height })
    added.push(page)
  }
  return added
}

/** Reads one document and works out how many pages it will take. */
async function prepare(item: ReportDocument): Promise<Prepared> {
  const fail = (problem: string): Prepared => ({ item, pages: 0, problem })
  const blob = item.doc.id ? await loadFile(item.doc.id).catch(() => undefined) : undefined
  if (!blob) return fail('file not available')
  const data = new Uint8Array(await blob.arrayBuffer())
  const kind = kindOf(data)
  if (!kind) return fail(/\.docx?$/i.test(item.doc.fileName) ? 'Word file' : 'unsupported file type')
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  try {
    const source: Source = kind === 'pdf' ? { pdf: await PDFDocument.load(data) } : { image: kind === 'jpg' ? await uprightJpeg(blob) : data, kind }
    // Some files open but fail while being added. Trying it on a throwaway file shows that up now,
    // so one bad file is left out instead of stopping the whole download.
    const probe = await PDFDocument.create()
    const font = await probe.embedFont(StandardFonts.Helvetica)
    const added = await place(probe, source)
    for (const page of added) await addStrip(page, font, item.doc.fileName.replace(/[^ -~]/g, '?'), '1')
    await probe.save()
    return { item, source, pages: added.length }
  } catch (error) {
    return fail(error instanceof Error && /encrypt/i.test(error.message) ? 'password-protected' : 'file could not be read')
  }
}

export async function prepareDocuments(items: ReportDocument[]): Promise<Prepared[]> {
  const out: Prepared[] = []
  for (const item of items) out.push(await prepare(item))
  return out
}

/** The label font covers Latin text only. */
const latin = (value: string) => value.replace(/₹/g, 'Rs.').replace(/[^\x20-\x7e\xa0-\xff–—·]/g, '?')

/**
 * Adds a strip above the page as the reader sees it, so nothing on the document
 * itself is covered, and writes the label there.
 */
async function addStrip(page: PDFPage, font: PDFFont, label: string, number: string) {
  const { rgb, degrees } = await import('pdf-lib')
  const turn = ((page.getRotation().angle % 360) + 360) % 360
  const { x, y, width: w, height: h } = page.getCropBox()
  // Which side of the stored page is the visible top depends on its rotation.
  const box =
    turn === 90 ? [x - STRIP, y, w + STRIP, h]
    : turn === 180 ? [x, y - STRIP, w, h + STRIP]
    : turn === 270 ? [x, y, w + STRIP, h]
    : [x, y, w, h + STRIP]
  page.setMediaBox(box[0], box[1], box[2], box[3])
  page.setCropBox(box[0], box[1], box[2], box[3])

  const seenWidth = turn === 90 || turn === 270 ? h : w
  /** A point `across` from the visible left and `up` from the strip's bottom edge. */
  const at = (across: number, up: number) =>
    turn === 90 ? { x: x - up, y: y + across }
    : turn === 180 ? { x: x + w - across, y: y - up }
    : turn === 270 ? { x: x + w + up, y: y + h - across }
    : { x: x + across, y: y + h + up }

  const size = 8.5
  const rotate = degrees(turn)
  const corner = at(0, 0)
  page.drawRectangle({ ...corner, width: seenWidth, height: STRIP, rotate, color: rgb(0.96, 0.97, 0.98) })
  page.drawRectangle({ ...corner, width: seenWidth, height: 1, rotate, color: rgb(0.77, 0.33, 0.11) })
  const room = seenWidth - font.widthOfTextAtSize(number, size) - 36
  let text = latin(label)
  while (text.length > 1 && font.widthOfTextAtSize(text, size) > room) text = `${text.slice(0, -2)}…`
  page.drawText(text, { ...at(12, 8), size, font, rotate, color: rgb(0.07, 0.09, 0.15) })
  page.drawText(number, { ...at(seenWidth - 12 - font.widthOfTextAtSize(number, size), 8), size, font, rotate, color: rgb(0.4, 0.44, 0.52) })
}

export async function appendDocuments(report: Uint8Array, prepared: Prepared[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  const out = await PDFDocument.load(report)
  const font = await out.embedFont(StandardFonts.Helvetica)
  const total = out.getPageCount() + prepared.reduce((sum, p) => sum + p.pages, 0)

  for (const { item, source, pages } of prepared) {
    if (!source) continue
    const label = [item.belongsTo, item.doc.type, item.doc.number, item.doc.fileName].filter(Boolean).join('  ·  ')
    const added = await place(out, source)
    for (let i = 0; i < pages; i++) await addStrip(added[i], font, label, `Page ${out.getPages().indexOf(added[i]) + 1} of ${total}`)
  }
  return out.save()
}
