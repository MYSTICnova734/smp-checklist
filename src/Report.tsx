import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Download } from 'lucide-react'
import type { Guide } from '../shared/types'

function Text({
  label,
  value,
  update,
  className = '',
}: {
  label: string
  value: string
  update: (value: string) => void
  className?: string
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = area.current!
    function resize() {
      el.style.height = 'auto'
      el.style.height = el.scrollHeight + 3 + 'px'
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [value])
  return (
    <textarea
      ref={area}
      className={'editable ' + className}
      rows={1}
      aria-label={label}
      value={value}
      onChange={(e) => update(e.target.value)}
    />
  )
}

export default function Report({
  guide,
  onBack,
  consolidated,
  onDirty,
}: {
  guide: Guide
  onBack: () => void
  consolidated: boolean
  onDirty: (dirty: boolean) => void
}) {
  const [chapters, setChapters] = useState(guide.chapters)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const count = chapters.reduce((n, d) => n + d.tasks.length, 0)
  const change = (apply: (copy: typeof chapters) => void) => {
    if (working) return
    const copy = structuredClone(chapters)
    apply(copy)
    setChapters(copy)
    onDirty(true)
    setError('')
  }
  async function download() {
    if (
      chapters.some(
        (d) =>
          !d.name.trim() ||
          d.tasks.some(
            (t) => !t.title.trim() || t.sections.some((s) => !s.heading.trim() || !s.text.trim()),
          ),
      )
    ) {
      setError('Fill in each heading and section before downloading.')
      return
    }
    setWorking(true)
    try {
      const { downloadGuide } = await import('./document')
      await downloadGuide(chapters, consolidated)
      onDirty(false)
    } catch {
      setError('Could not create the Word file. Please try again.')
    } finally {
      setWorking(false)
    }
  }
  return (
    <section className="mx-auto max-w-[820px]">
      <button className="link mb-5" onClick={onBack}>
        <ArrowLeft />
        Back to {consolidated ? 'domains' : 'checklist'}
      </button>
      <div className="title-row">
        <div>
          <h1>Report preview</h1>
          <p className="hint">
            {count} {count === 1 ? 'task' : 'tasks'} in {chapters.length}{' '}
            {chapters.length === 1 ? 'domain' : 'domains'}
          </p>
        </div>
        <button className="primary" disabled={working} onClick={download}>
          <Download />
          {working ? 'Preparing…' : 'Download Word (.docx)'}
        </button>
      </div>
      <div className="report-note" role="status">
        <strong>{guide.mode === 'ai' ? 'AI-organized guide' : 'Non-AI guide'}</strong>
        <span> {guide.reason || 'Your original wording and resources are preserved.'}</span>
        <p>Edit the text below before downloading. Your changes only affect this document.</p>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <article className="paper" aria-busy={working}>
        <p className="text-xs font-semibold tracking-widest text-slate-500">SAMARPANA</p>
        <h2 className="mb-6 mt-1 text-2xl font-semibold tracking-tight">Domain handover guide</h2>
        {chapters.map((d, i) => (
          <section key={d.id} className="chapter">
            <div className="editor-line text-xl font-semibold">
              <span>{i + 1}.</span>
              <Text
                label={'Domain ' + (i + 1)}
                value={d.name}
                update={(v) =>
                  change((c) => {
                    c[i].name = v
                  })
                }
              />
            </div>
            {!d.tasks.length && <p className="py-2 text-slate-500">No tasks recorded.</p>}
            {d.tasks.map((t, j) => (
              <div key={t.id} className="mt-3">
                <div className="editor-line text-base font-semibold">
                  <span>
                    {i + 1}.{j + 1}
                  </span>
                  <Text
                    label={'Task ' + (i + 1) + '.' + (j + 1)}
                    value={t.title}
                    update={(v) =>
                      change((c) => {
                        c[i].tasks[j].title = v
                      })
                    }
                  />
                </div>
                {t.sections.map((s, k) => (
                  <div key={k} className="mt-1">
                    <Text
                      label={'Section heading ' + (k + 1) + ' for ' + t.title}
                      value={s.heading}
                      className="font-semibold text-slate-700"
                      update={(v) =>
                        change((c) => {
                          c[i].tasks[j].sections[k].heading = v
                        })
                      }
                    />
                    <Text
                      label={s.heading + ' for ' + t.title}
                      value={s.text}
                      update={(v) =>
                        change((c) => {
                          c[i].tasks[j].sections[k].text = v
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            ))}
          </section>
        ))}
      </article>
    </section>
  )
}
