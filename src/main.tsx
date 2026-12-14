import { createProject, projectExtension, readProject } from './project'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, MouseEvent, PointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { checkMarkPath, createPDF, fieldSize, getSheet, loadEditorFonts, loadPDF, startRender } from './pdf'
import type { Field, Sheet } from './pdf'
import './style.css'

function Page({ sheet, index, adding, covering, busy, onChange, onSelect, onAdd, onMove, onDelete, selectedId, onError }: {
  sheet: Sheet
  index: number
  adding: boolean
  covering: boolean
  busy: boolean
  onChange: (field: Field) => void
  onSelect: (id: string) => void
  onAdd: (x: number, y: number, mask?: Field['box']) => void
  onMove: (id: string, box: Field['box']) => void
  onDelete: (id: string) => void
  selectedId?: string
  onError: (message: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const section = useRef<HTMLElement>(null)
  const drag = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null)
  const coverStart = useRef<[number, number] | null>(null)
  const [coverPreview, setCoverPreview] = useState<Field['box'] | null>(null)
  const page = sheet.page
  const { width, height } = sheet
  useEffect(() => {
    if (!canvas.current) return
    const render = startRender(page, canvas.current, Math.min(1.6, 1500 / Math.max(width, height)))
    void render.promise.catch(error => {
      if (error.name !== 'RenderingCancelledException') onError(error.message)
    })
    return () => render.cancel()
  }, [page, width, height, onError])

  function pagePoint(clientX: number, clientY: number) {
    const rect = section.current!.getBoundingClientRect()
    return [(clientX - rect.left) * width / rect.width, (clientY - rect.top) * height / rect.height]
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, field: Field, anchorX: number, anchorY: number) {
    if (event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    const [x, y] = pagePoint(event.clientX, event.clientY)
    drag.current = { pointerId: event.pointerId, offsetX: x - anchorX, offsetY: y - anchorY }
    event.currentTarget.setPointerCapture(event.pointerId)
    onSelect(field.id)
  }

  function moveField(field: Field, x: number, y: number) {
    const [, , w, h] = field.box
    const left = Math.max(0, Math.min(x, width - w))
    const top = Math.max(0, Math.min(y, height - h))
    if (left !== field.box[0] || top !== field.box[1]) onMove(field.id, [left, top, w, h])
  }

  function addText(event: MouseEvent<HTMLElement>) {
    if (!adding || covering || busy) return
    const [x, y] = pagePoint(event.clientX, event.clientY)
    onAdd(x, y)
  }

  function coverBox(event: PointerEvent<HTMLElement>): Field['box'] {
    const [startX, startY] = coverStart.current!
    const [rawX, rawY] = pagePoint(event.clientX, event.clientY)
    const x = Math.max(0, Math.min(width, rawX))
    const y = Math.max(0, Math.min(height, rawY))
    return [Math.min(startX, x), Math.min(startY, y), Math.abs(x - startX), Math.abs(y - startY)]
  }

  return <section ref={section} id={`page-${index + 1}`} aria-label={`หน้า ${index + 1}`}
    className={`relative mx-auto mb-6 max-w-[820px] scroll-mt-24 bg-white shadow-lg [container-type:inline-size] ${adding ? 'cursor-crosshair' : ''} ${covering ? 'touch-none select-none' : ''}`}
    onClick={addText}
    onPointerDown={event => {
      if (!covering || busy || event.button !== 0 || !event.isPrimary) return
      const [x, y] = pagePoint(event.clientX, event.clientY)
      coverStart.current = [Math.max(0, Math.min(width, x)), Math.max(0, Math.min(height, y))]
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={event => {
      if (event.isPrimary && coverStart.current) setCoverPreview(coverBox(event))
    }}
    onPointerUp={event => {
      if (!event.isPrimary || !coverStart.current) return
      const box = coverBox(event)
      coverStart.current = null
      setCoverPreview(null)
      if (box[2] >= 2 && box[3] >= 2) onAdd(box[0], box[1], box)
    }}
    onLostPointerCapture={() => { coverStart.current = null; setCoverPreview(null) }}>
    <canvas ref={canvas} className="block h-auto w-full" style={{ aspectRatio: width / height }} />
    {coverPreview && <div aria-hidden="true" className="pointer-events-none absolute z-20 border border-dashed border-blue-600 bg-white/75"
      style={{ left: `${100 * coverPreview[0] / width}%`, top: `${100 * coverPreview[1] / height}%`,
        width: `${100 * coverPreview[2] / width}%`, height: `${100 * coverPreview[3] / height}%` }} />}
    {sheet.fields.map(field => {
      const [x, y, w, h] = field.box
      const props = {
        'aria-label': field.label,
        className: `field ${adding ? 'pointer-events-none' : ''}`,
        style: {
          left: `${100 * x / width}%`, top: `${100 * y / height}%`,
          width: `${100 * w / width}%`, height: `${100 * h / height}%`,
          fontSize: `${100 * fieldSize(field) / width}cqw`, textAlign: field.alignment,
        },
        disabled: busy,
        autoComplete: 'off',
        maxLength: field.maxLen,
        spellCheck: false,
        onFocus: () => { if (field.type === 'text') onSelect(field.id) },
      }
      const edit = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...field, value: event.currentTarget.value })
      if (field.type !== 'text') {
        return <input key={field.id} {...props} type={field.type} name={field.name}
          checked={field.checked ?? false} onChange={event => onChange({ ...field, checked: event.currentTarget.checked })} />
      }
      if (!field.added && field.multiline) return <textarea key={field.id} {...props} value={field.value} onChange={edit} />
      if (!field.added) return <input key={field.id} {...props} type="text" value={field.value} onChange={edit} />
      return <div key={field.id} className="group contents">
        {field.checkMark || field.cover ? <button type="button" autoFocus disabled={busy} aria-label={field.label}
          className={`absolute grid place-items-center text-[#101c32] ${field.cover ? 'bg-white' : ''} focus-visible:outline-2 focus-visible:outline-blue-700 ${selectedId === field.id ? 'outline outline-blue-500/60' : 'hover:outline hover:outline-blue-500/60'} ${adding ? 'pointer-events-none' : ''}`}
          style={props.style} onFocus={() => onSelect(field.id)} onClick={() => onSelect(field.id)}>
          {field.checkMark && <svg aria-hidden="true" viewBox="0 0 12 12" className="size-full" fill="none"
            stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d={checkMarkPath} />
          </svg>}
        </button> : <textarea {...props} className={`${props.className} overflow-hidden [overflow-wrap:anywhere]`}
          style={{ ...props.style, padding: `${100 / width}cqw ${200 / width}cqw`, lineHeight: 1.22 }}
          value={field.value} onChange={edit} autoFocus />}
        {selectedId === field.id && !adding && <button type="button" disabled={busy}
          aria-label={field.cover ? 'ลบพื้นที่ปิดทับนี้' : field.checkMark ? 'ลบเครื่องหมายถูกนี้' : 'ลบช่องข้อความนี้'}
          title={field.cover ? 'ลบพื้นที่ปิดทับนี้' : field.checkMark ? 'ลบเครื่องหมายถูกนี้' : 'ลบช่องข้อความนี้'}
          className="absolute z-[12] grid size-6 cursor-pointer place-items-center rounded border border-red-300 bg-white text-red-700 shadow-sm hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700 disabled:opacity-50"
          style={{
            left: `${100 * (x + w) / width}%`,
            top: `${100 * y / height}%`,
            translate: y >= 24 ? 'calc(-200% - 4px) -100%' : 'calc(-200% - 4px) 0',
          }}
          onClick={() => onDelete(field.id)}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7h16m-10-3h4m4 3-1 13H7L6 7m4 4v5m4-5v5" />
          </svg>
        </button>}
        {(['move', 'resize'] as const).map(action => {
          const resizing = action === 'resize'
          const anchorX = resizing ? x + w : x
          const anchorY = resizing ? y + h : y
          const adjust = (left: number, top: number) => {
            if (!resizing) {
              moveField(field, left, top)
              return
            }
            const nextWidth = Math.min(width - x, Math.max(field.cover ? 2 : field.checkMark ? 5 : 24, left - x))
            const nextHeight = Math.min(height - y, Math.max(field.cover ? 2 : field.checkMark ? 5 : 12, top - y))
            if (nextWidth !== w || nextHeight !== h) onMove(field.id, [x, y, nextWidth, nextHeight])
          }
          return <button key={action} type="button" disabled={busy || adding}
            aria-label={resizing ? 'ปรับขนาดช่องข้อความ' : 'ย้ายช่องข้อความ'}
            title={resizing ? 'ลากเพื่อปรับความกว้างและความสูง' : 'ลากเพื่อย้าย หรือใช้ปุ่มลูกศร'}
            className={`absolute z-[11] grid size-6 touch-none select-none place-items-center rounded border border-blue-700 bg-white text-sm text-blue-800 shadow-sm focus:opacity-100 disabled:hidden ${resizing ? 'cursor-nwse-resize' : 'cursor-grab active:cursor-grabbing'} ${selectedId === field.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
            style={{
              left: `${100 * (x + w) / width}%`,
              top: `${100 * (resizing ? y + h : y) / height}%`,
              translate: resizing ? '-50% -50%' : y >= 24 ? '-100% -100%' : '-100% 0',
            }}
            onPointerDown={event => startDrag(event, field, anchorX, anchorY)}
            onPointerMove={event => {
              const activeDrag = drag.current
              if (!activeDrag || activeDrag.pointerId !== event.pointerId) return
              const [left, top] = pagePoint(event.clientX, event.clientY)
              adjust(left - activeDrag.offsetX, top - activeDrag.offsetY)
            }}
            onLostPointerCapture={() => { drag.current = null }}
            onKeyDown={event => {
              const offsets: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
              const offset = offsets[event.key]
              if (!offset) return
              event.preventDefault()
              const step = event.shiftKey ? 5 : 1
              adjust(anchorX + offset[0] * step, anchorY + offset[1] * step)
            }}>{resizing ? '⤡' : '✥'}</button>
        })}
      </div>
    })}
  </section>
}

function App() {
  const input = useRef<HTMLInputElement>(null)
  const source = useRef<ArrayBuffer | null>(null)
  const active = useRef<ReturnType<typeof loadPDF> | null>(null)
  const [sheets, setSheets] = useState<Sheet[]>([])
  const [filename, setFilename] = useState('')
  const [status, setStatus] = useState('รองรับข้อความภาษาไทยและอังกฤษ')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [adding, setAdding] = useState<'text' | 'check' | 'cover' | null>(null)
  const [added, setAdded] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  const [latestFontSize, setLatestFontSize] = useState<number | null>(null)
  const [selected, setSelected] = useState<{ index: number; id: string } | null>(null)
  const selectedField = selected && sheets[selected.index]?.fields.find(field => field.id === selected.id)

  useEffect(() => {
    if (!dirty) return
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty])

  async function open(file?: File) {
    if (!file || busy || (dirty && !confirm('เปิดเอกสารใหม่และปิดเอกสารที่กำลังกรอกหรือไม่?'))) return
    let next: ReturnType<typeof loadPDF> | undefined
    setBusy(true)
    setStatus('กำลังเปิดเอกสาร…')
    try {
      await loadEditorFonts()
      const bytes = await file.arrayBuffer()
      const restored = file.name.toLowerCase().endsWith(projectExtension) ? readProject(bytes) : null
      const original = restored?.pdf ?? bytes
      next = loadPDF(original.slice(0))
      const pdf = await next.promise
      const permissions = await pdf.getPermissions()
      if (permissions && !permissions.includes(4) && !permissions.includes(2048)) throw new Error('ไฟล์นี้ปิดสิทธิ์การพิมพ์')
      const loaded: Sheet[] = []
      for (let page = 1; page <= pdf.numPages; page++) loaded.push(await getSheet(await pdf.getPage(page)))
      if (restored) {
        if (restored.project.pages.length !== loaded.length) throw new Error('จำนวนหน้าในไฟล์งานไม่ตรงกับ PDF')
        loaded.forEach((sheet, index) => { sheet.fields = restored.project.pages[index] })
      }
      const previous = active.current
      source.current = original
      active.current = next
      setSheets(loaded)
      setFilename(restored?.project.filename ?? file.name)
      setAdded(restored?.project.added ?? [])
      if (restored) setLatestFontSize(restored.project.latestFontSize)
      setSelected(null)
      setAdding(null)
      setDirty(false)
      setStatus(`${restored ? 'เปิดงานเดิมแล้ว · ' : ''}${loaded.length} หน้า · ${loaded.reduce((total, sheet) => total + sheet.fields.length, 0)} ช่องกรอก`)
      if (previous) void previous.destroy()
    } catch (error) {
      if (next) void next.destroy().catch(() => {})
      setStatus(`เปิดไฟล์ไม่สำเร็จ: ${(error as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  function selectField(index: number, id: string) {
    setSelected({ index, id })
    setSheets(current => current.map((sheet, pageIndex) => pageIndex === index ? {
      ...sheet,
      fields: sheet.fields.map(field => field.id === id && field.fontSize === undefined
        ? { ...field, fontSize: latestFontSize }
        : field),
    } : sheet))
  }

  function update(index: number, field: Field) {
    setDirty(true)
    setSheets(current => current.map((sheet, pageIndex) => ({
      ...sheet,
      fields: sheet.fields.map(item => {
        if (pageIndex === index && item.id === field.id) return field
        if (field.type === 'radio' && field.checked && item.type === 'radio' && item.name === field.name) return { ...item, checked: false }
        return item
      }),
    })))
  }

  function add(index: number, x: number, y: number, mask?: Field['box']) {
    const id = crypto.randomUUID()
    const checkMark = adding === 'check'
    setSheets(current => current.map((sheet, pageIndex) => {
      if (pageIndex !== index) return sheet
      const markSize = Math.min(12, sheet.width, sheet.height)
      const left = Math.max(0, Math.min(checkMark ? x - markSize / 2 : x, sheet.width - (checkMark ? markSize : 90)))
      const top = Math.max(0, Math.min(checkMark ? y - markSize / 2 : y, sheet.height - (checkMark ? markSize : 18)))
      return {
        ...sheet,
        fields: [...sheet.fields, {
          id, box: mask ?? [left, top, checkMark ? markSize : Math.min(220, sheet.width - left), checkMark ? markSize : 18], type: 'text',
          label: mask ? 'พื้นที่ปิดทับ' : checkMark ? 'เครื่องหมายถูกที่เพิ่ม' : 'ข้อความที่เพิ่ม', value: '', alignment: 'left', added: true, checkMark, cover: Boolean(mask),
        }],
      }
    }))
    setAdded(current => [...current, id])
    setAdding(null)
    setDirty(true)
  }

  function move(index: number, id: string, box: Field['box']) {
    setDirty(true)
    setSheets(current => current.map((sheet, pageIndex) => pageIndex === index ? {
      ...sheet,
      fields: sheet.fields.map(field => field.id === id ? { ...field, box } : field),
    } : sheet))
  }

  function deleteAdded(id: string) {
    setSheets(current => current.map(sheet => ({
      ...sheet,
      fields: sheet.fields.filter(field => !field.added || field.id !== id),
    })))
    setAdded(current => current.filter(addedId => addedId !== id))
    setSelected(current => current?.id === id ? null : current)
    setDirty(true)
  }

  function saveProject() {
    if (!source.current || busy || !sheets.length) return
    try {
      const blob = createProject(source.current, {
        filename, pages: sheets.map(sheet => sheet.fields), added, latestFontSize,
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename.replace(/\.pdf$/i, '') + projectExtension
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setDirty(false)
      setStatus('บันทึกงานแล้ว เปิดไฟล์ .pdfdesk เพื่อแก้ต่อได้')
    } catch (error) {
      setStatus(`บันทึกงานไม่สำเร็จ: ${(error as Error).message}`)
    }
  }

  async function output(print: boolean) {
    const preview = print ? window.open('', '_blank') : null
    if (print && !preview) {
      setStatus('อนุญาตป๊อปอัปเพื่อเปิดหน้าพิมพ์')
      return
    }
    if (preview) {
      preview.opener = null
      preview.document.body.textContent = 'กำลังเตรียมหน้าพิมพ์…'
    }
    setBusy(true)
    setStatus('กำลังสร้าง PDF…')
    try {
      const url = URL.createObjectURL(await createPDF(sheets))
      if (preview && !preview.closed) {
        preview.location.replace(url)
        setStatus('เปิด PDF สำหรับพิมพ์แล้ว')
      } else if (!print) {
        const link = document.createElement('a')
        link.href = url
        link.download = filename.replace(/\.pdf$/i, '') + '-filled.pdf'
        link.click()
        setStatus('ส่งออก PDF แล้ว · ใช้บันทึกงานหากต้องการกลับมาแก้ต่อ')
      } else {
        setStatus('หน้าพิมพ์ถูกปิด')
      }
      window.setTimeout(() => URL.revokeObjectURL(url), preview ? 600_000 : 60_000)
    } catch (error) {
      preview?.close()
      setStatus(`สร้าง PDF ไม่สำเร็จ: ${(error as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return <div className="min-h-screen bg-slate-100 font-sans text-slate-900">
    <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-6">
      <div className="flex items-center gap-2 font-bold"><span className="hidden rounded-lg bg-blue-100 px-2 py-1 text-xs text-blue-800 sm:block">PDF</span>PDF Desk</div>
      <div className="flex flex-wrap gap-2">
        <input ref={input} type="file" accept="application/pdf,.pdf,.pdfdesk" hidden onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          void open(file)
        }} />
        <button className="button" disabled={busy} onClick={() => input.current?.click()}>เปิด PDF / ไฟล์งาน</button>
        <button className="button" disabled={busy || !sheets.length} onClick={() => void output(true)}>พิมพ์</button>
        <button className="button" disabled={busy || !sheets.length} onClick={() => void output(false)}>ส่งออก PDF</button>
        <button className="button primary" disabled={busy || !sheets.length} onClick={saveProject}>บันทึกงาน</button>
      </div>
      {selectedField && !selectedField.checkMark && !selectedField.cover && selected && <label className="flex items-center gap-2 text-sm">
        ขนาดตัวอักษร
        <select className="button" aria-label="ขนาดตัวอักษร" value={selectedField.fontSize ?? ''}
          disabled={busy} onChange={event => {
            const fontSize = event.currentTarget.value ? Number(event.currentTarget.value) : null
            setLatestFontSize(fontSize)
            update(selected.index, { ...selectedField, fontSize })
          }}>
          <option value="">พอดีช่องอัตโนมัติ</option>
          {[4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16].map(size => <option key={size} value={size}>{size} pt</option>)}
        </select>
      </label>}
    </header>
    <main className="min-h-[calc(100vh-4rem)] md:grid md:grid-cols-[250px_minmax(0,1fr)]">
      <aside className="border-r border-slate-200 bg-slate-50 p-3 md:p-6">
        <p className="text-sm font-bold text-blue-900">เอกสาร</p>
        <h1 className="mt-1 text-xl font-bold [overflow-wrap:anywhere]">{filename || 'กรอกแบบฟอร์ม PDF'}</h1>
        <p role="status" className="mt-2 text-sm text-slate-600">{status}</p>
        {sheets.length > 0 && <>
          <nav className="mt-4 flex flex-wrap gap-2" aria-label="หน้าเอกสาร">
            {sheets.map((sheet, index) => <a key={sheet.page.pageNumber} href={`#page-${index + 1}`} className="button">หน้า {index + 1}</a>)}
          </nav>
          <div className="mt-5">
            <p className="mb-2 text-sm font-bold text-blue-900">เครื่องมือ</p>
            <div className="flex flex-wrap gap-2">
              <button className={`button ${adding === 'text' ? 'primary' : ''}`} aria-pressed={adding === 'text'} disabled={busy} onClick={() => setAdding(adding === 'text' ? null : 'text')}>＋ เพิ่มข้อความ</button>
              <button className={`button ${adding === 'check' ? 'primary' : ''}`} aria-pressed={adding === 'check'} disabled={busy} onClick={() => setAdding(adding === 'check' ? null : 'check')}>✓ เพิ่มเครื่องหมายถูก</button>
              <button className={`button ${adding === 'cover' ? 'primary' : ''}`} aria-pressed={adding === 'cover'} disabled={busy} onClick={() => setAdding(adding === 'cover' ? null : 'cover')}>ปิดทับข้อความ</button>
              <button className="button" disabled={busy || !added.length} onClick={() => { const id = added.at(-1); if (id) deleteAdded(id) }}>ลบรายการที่เพิ่มล่าสุด</button>
            </div>
            <p className="mt-2 text-sm text-slate-600">ใช้ปิดทับข้อความแล้วลากคลุมบริเวณที่ต้องการ คลิกช่องสีฟ้าเพื่อกรอก หรือเลือกเครื่องมือแล้วคลิกบนหน้าเอกสาร ลาก ✥ เพื่อย้าย หรือ ⤡ เพื่อขยายช่องข้อความ กด Enter เพื่อขึ้นบรรทัดใหม่</p>
          </div>
        </>}
      </aside>
      <section className={`min-w-0 p-2 sm:p-6 ${dragging ? 'ring-2 ring-inset ring-blue-600' : ''}`}
        onDragOver={event => { event.preventDefault(); setDragging(true) }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
        onDrop={event => { event.preventDefault(); setDragging(false); void open(event.dataTransfer.files[0]) }}>
        {sheets.length ? sheets.map((sheet, index) => <Page key={index} sheet={sheet} index={index}
          busy={busy} adding={adding !== null} covering={adding === 'cover'} onChange={field => update(index, field)} onSelect={id => selectField(index, id)} onAdd={(x, y, mask) => add(index, x, y, mask)} onMove={(id, box) => move(index, id, box)} onDelete={deleteAdded} selectedId={selected?.index === index ? selected.id : undefined} onError={setStatus} />) :
          <div className="mx-auto mt-[4vh] max-w-[700px] rounded-3xl border border-dashed border-slate-400 bg-white px-4 py-16 text-center">
            <span className="inline-grid h-[68px] w-[62px] place-items-center rounded-xl bg-blue-100 text-sm font-bold text-blue-800">PDF</span>
            <h2 className="mt-3 text-2xl font-bold">เปิดไฟล์เพื่อเริ่มกรอก</h2>
            <p className="my-3">ลาก PDF หรือไฟล์งาน .pdfdesk มาวางที่นี่</p>
            <button className="button primary" disabled={busy} onClick={() => input.current?.click()}>เลือก PDF / ไฟล์งาน</button>
            <p className="mt-5 text-sm text-slate-600">ไฟล์และข้อความประมวลผลในเบราว์เซอร์ของคุณ</p>
          </div>}
      </section>
    </main>
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
