import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, MouseEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { createPDF, fieldSize, getSheet, loadEditorFonts, loadPDF, startRender } from './pdf'
import type { Field, Sheet } from './pdf'
import './style.css'

function Page({ sheet, index, adding, busy, onChange, onSelect, onAdd, onError }: {
  sheet: Sheet
  index: number
  adding: boolean
  busy: boolean
  onChange: (field: Field) => void
  onSelect: (id: string) => void
  onAdd: (x: number, y: number) => void
  onError: (message: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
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

  function addText(event: MouseEvent<HTMLElement>) {
    if (!adding || busy) return
    const rect = event.currentTarget.getBoundingClientRect()
    onAdd((event.clientX - rect.left) * width / rect.width, (event.clientY - rect.top) * height / rect.height)
  }

  return <section id={`page-${index + 1}`} aria-label={`หน้า ${index + 1}`}
    className={`relative mx-auto mb-6 max-w-[820px] scroll-mt-24 bg-white shadow-lg [container-type:inline-size] ${adding ? 'cursor-crosshair' : ''}`}
    onClick={addText}>
    <canvas ref={canvas} className="block h-auto w-full" style={{ aspectRatio: width / height }} />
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
      return field.multiline
        ? <textarea key={field.id} {...props} value={field.value} onChange={edit} />
        : <input key={field.id} {...props} type="text" value={field.value} onChange={edit} autoFocus={field.added} />
    })}
  </section>
}

function App() {
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<ReturnType<typeof loadPDF> | null>(null)
  const [sheets, setSheets] = useState<Sheet[]>([])
  const [filename, setFilename] = useState('')
  const [status, setStatus] = useState('รองรับข้อความภาษาไทยและอังกฤษ')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [adding, setAdding] = useState(false)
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
      next = loadPDF(await file.arrayBuffer())
      const pdf = await next.promise
      const permissions = await pdf.getPermissions()
      if (permissions && !permissions.includes(4) && !permissions.includes(2048)) throw new Error('ไฟล์นี้ปิดสิทธิ์การพิมพ์')
      const loaded: Sheet[] = []
      for (let page = 1; page <= pdf.numPages; page++) loaded.push(await getSheet(await pdf.getPage(page)))
      const previous = active.current
      active.current = next
      setSheets(loaded)
      setFilename(file.name)
      setAdded([])
      setSelected(null)
      setAdding(false)
      setDirty(false)
      setStatus(`${loaded.length} หน้า · ${loaded.reduce((total, sheet) => total + sheet.fields.length, 0)} ช่องกรอก`)
      if (previous) void previous.destroy()
    } catch (error) {
      if (next) void next.destroy().catch(() => {})
      setStatus(`เปิด PDF ไม่สำเร็จ: ${(error as Error).message}`)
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

  function add(index: number, x: number, y: number) {
    const id = crypto.randomUUID()
    setSheets(current => current.map((sheet, pageIndex) => {
      if (pageIndex !== index) return sheet
      const left = Math.max(0, Math.min(x, sheet.width - 90))
      const top = Math.max(0, Math.min(y, sheet.height - 18))
      return {
        ...sheet,
        fields: [...sheet.fields, {
          id, box: [left, top, Math.min(220, sheet.width - left), 18], type: 'text',
          label: 'ข้อความที่เพิ่ม', value: '', alignment: 'left', added: true,
        }],
      }
    }))
    setAdded(current => [...current, id])
    setAdding(false)
    setDirty(true)
  }

  function undo() {
    const id = added.at(-1)
    setSheets(current => current.map(sheet => ({ ...sheet, fields: sheet.fields.filter(field => field.id !== id) })))
    setAdded(current => current.slice(0, -1))
    setDirty(true)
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
        setDirty(false)
        setStatus('สร้าง PDF ฉบับกรอกแล้ว')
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
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          void open(file)
        }} />
        <button className="button" disabled={busy} onClick={() => input.current?.click()}>เปิด PDF</button>
        <button className="button" disabled={busy || !sheets.length} onClick={() => void output(true)}>พิมพ์</button>
        <button className="button primary" disabled={busy || !sheets.length} onClick={() => void output(false)}>บันทึก PDF</button>
      </div>
      {selectedField && selected && <label className="flex items-center gap-2 text-sm">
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
              <button className={`button ${adding ? 'primary' : ''}`} aria-pressed={adding} disabled={busy} onClick={() => setAdding(!adding)}>＋ เพิ่มข้อความ</button>
              <button className="button" disabled={busy || !added.length} onClick={undo}>ลบข้อความที่เพิ่มล่าสุด</button>
            </div>
            <p className="mt-2 text-sm text-slate-600">คลิกช่องสีฟ้าเพื่อกรอก หรือเลือกเพิ่มข้อความแล้วคลิกบนหน้าเอกสาร</p>
          </div>
        </>}
      </aside>
      <section className={`min-w-0 p-2 sm:p-6 ${dragging ? 'ring-2 ring-inset ring-blue-600' : ''}`}
        onDragOver={event => { event.preventDefault(); setDragging(true) }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
        onDrop={event => { event.preventDefault(); setDragging(false); void open(event.dataTransfer.files[0]) }}>
        {sheets.length ? sheets.map((sheet, index) => <Page key={index} sheet={sheet} index={index}
          busy={busy} adding={adding} onChange={field => update(index, field)} onSelect={id => selectField(index, id)} onAdd={(x, y) => add(index, x, y)} onError={setStatus} />) :
          <div className="mx-auto mt-[4vh] max-w-[700px] rounded-3xl border border-dashed border-slate-400 bg-white px-4 py-16 text-center">
            <span className="inline-grid h-[68px] w-[62px] place-items-center rounded-xl bg-blue-100 text-sm font-bold text-blue-800">PDF</span>
            <h2 className="mt-3 text-2xl font-bold">เปิดไฟล์เพื่อเริ่มกรอก</h2>
            <p className="my-3">ลาก PDF มาวางที่นี่ หรือเลือกไฟล์จากเครื่อง</p>
            <button className="button primary" disabled={busy} onClick={() => input.current?.click()}>เลือกไฟล์ PDF</button>
            <p className="mt-5 text-sm text-slate-600">ไฟล์และข้อความประมวลผลในเบราว์เซอร์ของคุณ</p>
          </div>}
      </section>
    </main>
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
