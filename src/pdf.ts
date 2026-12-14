import * as pdfjs from 'pdfjs-dist'
import type { PDFPageProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { PDFDocument } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import latinFont from '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url'
import thaiFont from '@fontsource/noto-sans-thai/files/noto-sans-thai-thai-400-normal.woff?url'

pdfjs.GlobalWorkerOptions.workerSrc = worker
const assetRoot = new URL(import.meta.env.BASE_URL + 'pdfjs/', location.href).href

export interface Field {
  id: string
  box: [number, number, number, number]
  type: 'text' | 'checkbox' | 'radio'
  label: string
  name?: string
  maxLen?: number
  multiline?: boolean
  alignment: 'left' | 'center' | 'right'
  value: string
  checked?: boolean
  added?: boolean
  checkMark?: boolean
  cover?: boolean
  fontSize?: number | null
}

export interface Sheet {
  page: PDFPageProxy
  width: number
  height: number
  fields: Field[]
}

export function loadPDF(data: ArrayBuffer) {
  const loading = pdfjs.getDocument({
    data,
    cMapUrl: assetRoot + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assetRoot + 'standard_fonts/',
    isEvalSupported: false,
  })
  loading.onPassword = (update: (password: string) => void, reason: number) => {
    const password = prompt(reason === 2 ? 'รหัสผ่านไม่ถูกต้อง กรุณาลองอีกครั้ง' : 'กรอกรหัสผ่าน PDF')
    if (password === null) void loading.destroy()
    else update(password)
  }
  return loading
}

interface Widget {
  id: string
  subtype: string
  hidden?: boolean
  noView?: boolean
  rect: number[]
  alternativeText?: string
  fieldName?: string
  fieldType?: string
  checkBox?: boolean
  radioButton?: boolean
  fieldValue?: string
  buttonValue?: string
  maxLen?: number
  multiLine?: boolean
  textAlignment?: number
}

export async function getSheet(page: PDFPageProxy): Promise<Sheet> {
  const viewport = page.getViewport({ scale: 1 })
  const annotations: Widget[] = await page.getAnnotations()
  const fields: Field[] = []
  for (const widget of annotations) {
    if (widget.subtype !== 'Widget' || widget.hidden || widget.noView) continue
    const type = widget.fieldType === 'Tx' ? 'text' : widget.checkBox ? 'checkbox' : widget.radioButton ? 'radio' : null
    if (!type) continue
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(widget.rect)
    const width = Math.abs(x2 - x1)
    const height = Math.abs(y2 - y1)
    if (!width || !height) continue
    fields.push({
      id: widget.id,
      box: [Math.min(x1, x2), Math.min(y1, y2), width, height],
      type,
      label: widget.alternativeText || widget.fieldName || 'ช่องกรอก',
      name: widget.fieldName,
      maxLen: widget.maxLen && widget.maxLen > 0 ? widget.maxLen : undefined,
      multiline: widget.multiLine,
      alignment: (['left', 'center', 'right'] as const)[widget.textAlignment ?? 0] ?? 'left',
      value: type === 'text' ? String(widget.fieldValue ?? '') : '',
      checked: type === 'radio' ? widget.fieldValue === widget.buttonValue : Boolean(widget.fieldValue && widget.fieldValue !== 'Off'),
    })
  }
  return { page, width: viewport.width, height: viewport.height, fields }
}

export function startRender(page: PDFPageProxy, canvas: HTMLCanvasElement, scale: number, print = false) {
  const viewport = page.getViewport({ scale })
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('เปิดพื้นที่แสดง PDF ไม่สำเร็จ')
  return page.render({
    canvasContext: context, viewport,
    annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
    intent: print ? 'print' : 'display',
  })
}

const fontStyle = (points: number) => `${points}px "Noto Sans Thai", "Noto Sans", sans-serif`
let measureContext: CanvasRenderingContext2D | null = null

export function loadEditorFonts() {
  return Promise.all([
    document.fonts.load('12px "Noto Sans Thai"', 'ภาษาไทย'),
    document.fonts.load('12px "Noto Sans"', 'English'),
  ])
}

export function fieldSize(field: Field) {
  const [, , width, height] = field.box
  const size = field.fontSize ?? Math.max(5, Math.min(12, height * 0.7))
  if (field.fontSize || field.type !== 'text' || field.added || field.multiline || !field.value) return size
  measureContext ??= document.createElement('canvas').getContext('2d')
  if (!measureContext) return size
  const available = Math.max(1, width - 4)
  measureContext.font = fontStyle(size)
  const measured = measureContext.measureText(field.value).width
  return measured > available ? size * available / measured : size
}

export const checkMarkPath = 'M 2 6.5 L 4.5 9 L 10 3'

function paint(ctx: CanvasRenderingContext2D, field: Field, scale: number) {
  const { box: [x, y, w, h], type, multiline, alignment } = field
  if (field.cover) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(x * scale, y * scale, w * scale, h * scale)
    return []
  }
  if (field.checkMark) {
    const size = Math.min(w, h)
    ctx.save()
    ctx.translate((x + (w - size) / 2) * scale, (y + (h - size) / 2) * scale)
    ctx.scale(size * scale / 12, size * scale / 12)
    ctx.strokeStyle = '#101c32'
    ctx.lineWidth = 1.6
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(new Path2D(checkMarkPath))
    ctx.restore()
    return []
  }
  const value = type === 'text'  ? field.value : field.checked ? '✓' : ''
  if (!value) return []
  const size = fieldSize(field)
  ctx.save()
  ctx.scale(scale, scale)
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.fillStyle = '#101c32'
  ctx.textBaseline = 'middle'
  ctx.font = fontStyle(size)
  const lines: string[] = []
  if (field.added) {
    const words = new Intl.Segmenter('th', { granularity: 'word' })
    const graphemes = new Intl.Segmenter('th', { granularity: 'grapheme' })
    const available = Math.max(1, w - 4)
    for (const paragraph of value.split('\n')) {
      let line = ''
      for (const { segment } of words.segment(paragraph)) {
        if (line && ctx.measureText(line + segment).width > available) {
          lines.push(line.trimEnd())
          line = ''
        }
        if (!line && !segment.trim()) continue
        for (const character of graphemes.segment(segment)) {
          if (line && ctx.measureText(line + character.segment).width > available) {
            lines.push(line.trimEnd())
            line = ''
          }
          line += character.segment
        }
      }
      lines.push(line.trimEnd())
    }
  } else if (multiline) {
    const graphemes = new Intl.Segmenter('th', { granularity: 'grapheme' })
    for (const paragraph of value.split('\n')) {
      let line = ''
      for (const { segment } of graphemes.segment(paragraph)) {
        if (line && ctx.measureText(line + segment).width > w - 4) {
          lines.push(line)
          line = ''
        }
        line += segment
      }
      lines.push(line)
    }
  } else {
    lines.push(value)
  }
  const step = field.added ? size * 1.22 : multiline ? Math.min(size * 1.22, h / lines.length) : h
  const drawnSize = multiline ? Math.min(size, step * 0.82) : size
  ctx.font = fontStyle(drawnSize)
  const align = type === 'text' ? alignment : 'center'
  const text = lines.map((line, index) => {
    const measured = ctx.measureText(line).width
    const width = Math.min(measured, Math.max(1, w - 4))
    const left = align === 'center' ? x + (w - width) / 2 : align === 'right' ? x + w - width - 2 : x + 2
    const middle = y + (field.added ? 1 : 0) + step * (index + 0.5)
    ctx.fillText(line, left, middle)
    return { line, left, middle, size: drawnSize, width }
  })
  ctx.restore()
  return text
}

export async function createPDF(sheets: Sheet[]) {
  await loadEditorFonts()
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const fonts = await Promise.all([latinFont, thaiFont].map(async url => {
    const response = await fetch(url)
    if (!response.ok) throw new Error('โหลดฟอนต์ไม่สำเร็จ')
    return pdf.embedFont(await response.arrayBuffer(), { subset: true })
  }))
  for (const sheet of sheets) {
    const scale = Math.min(3, 3600 / Math.max(sheet.width, sheet.height))
    const canvas = document.createElement('canvas')
    await startRender(sheet.page, canvas, scale, true).promise
    const ctx = canvas.getContext('2d', { alpha: false })!
    const text = sheet.fields.flatMap(field => paint(ctx, field, scale))
    const page = pdf.addPage([sheet.width, sheet.height])
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      result => result ? resolve(result) : reject(new Error('สร้างภาพหน้า PDF ไม่สำเร็จ')),
      'image/png',
    ))
    const image = await pdf.embedPng(await blob.arrayBuffer())
    page.drawImage(image, { x: 0, y: 0, width: sheet.width, height: sheet.height })
    for (const { line, left, middle, size, width } of text) {
      const runs = (line.match(/[\u0E00-\u0E7F]+|[^\u0E00-\u0E7F]+/gu) ?? []).map(run => {
        const font = fonts[/[\u0E00-\u0E7F]/u.test(run) ? 1 : 0]
        return { run, font, width: font.widthOfTextAtSize(run, size) }
      })
      const total = runs.reduce((sum, run) => sum + run.width, 0)
      const ratio = Math.min(1, width / (total || 1))
      let x = left
      for (const run of runs) {
        page.drawText(run.run, { x, y: sheet.height - middle - size * 0.33, size: size * ratio, font: run.font, opacity: 0 })
        x += run.width * ratio
      }
    }
    canvas.width = canvas.height = 1
  }
  return new Blob([new Uint8Array(await pdf.save()).buffer], { type: 'application/pdf' })
}
