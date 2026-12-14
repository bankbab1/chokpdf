import type { Field } from './pdf'

export const projectExtension = '.pdfdesk'

export interface Project {
  filename: string
  pages: Field[][]
  added: string[]
  latestFontSize: number | null
}

function validFont(value: unknown) {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0)
}

function validField(value: unknown): value is Field {
  if (!value || typeof value !== 'object') return false
  const field = value as Partial<Field>
  return typeof field.id === 'string' && typeof field.label === 'string' &&
    typeof field.value === 'string' &&
    (field.type === 'text' || field.type === 'checkbox' || field.type === 'radio') &&
    (field.alignment === 'left' || field.alignment === 'center' || field.alignment === 'right') &&
    Array.isArray(field.box) && field.box.length === 4 &&
    field.box.every(Number.isFinite) && field.box[2] > 0 && field.box[3] > 0 &&
    (field.fontSize === undefined || validFont(field.fontSize)) &&
    (field.name === undefined || typeof field.name === 'string') &&
    (field.maxLen === undefined || (Number.isInteger(field.maxLen) && field.maxLen > 0)) &&
    [field.checked, field.multiline, field.added, field.checkMark, field.cover]
      .every(flag => flag === undefined || typeof flag === 'boolean')
}

export function createProject(pdf: ArrayBuffer, project: Project) {
  const header = new TextEncoder().encode(JSON.stringify({ ...project, format: 'pdfdesk', version: 1 }))
  const length = new DataView(new ArrayBuffer(4))
  length.setUint32(0, header.length)
  return new Blob([length.buffer, header, pdf], { type: 'application/octet-stream' })
}

export function readProject(bytes: ArrayBuffer): { pdf: ArrayBuffer; project: Project } {
  const invalid = () => new Error('ไฟล์งาน PDF Desk เสียหายหรือเป็นเวอร์ชันที่ยังไม่รองรับ')
  if (bytes.byteLength < 5) throw invalid()
  const end = 4 + new DataView(bytes).getUint32(0)
  if (end >= bytes.byteLength) throw invalid()
  let project
  try {
    project = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, end - 4)))
  } catch {
    throw invalid()
  }
  if (!project || project.format !== 'pdfdesk' || project.version !== 1 ||
      typeof project.filename !== 'string' || !project.filename ||
      !validFont(project.latestFontSize) || !Array.isArray(project.pages) ||
      !project.pages.every((page: unknown) => Array.isArray(page) && page.every(validField)) ||
      !Array.isArray(project.added)) throw invalid()

  const added = new Set(project.pages.flat().filter((field: Field) => field.added).map((field: Field) => field.id))
  if (added.size !== project.added.length || new Set(project.added).size !== added.size ||
      !project.added.every((id: unknown) => added.has(id))) throw invalid()
  return { pdf: bytes.slice(end), project }
}
