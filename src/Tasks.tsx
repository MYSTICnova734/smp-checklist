import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowLeft, CalendarDays, Check, FileText, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Domain, Task, TaskFields } from '../shared/types'
import { changeTask, writeTask } from './data'

const format = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const filters = ['All', 'Pending', 'Completed'] as const

function Links({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s<>"']+)/gi).map((part, i) =>
        /^https?:\/\//i.test(part) ? (
          <a
            key={i}
            className="underline underline-offset-2"
            href={part}
            rel="noopener noreferrer"
            target="_blank"
          >
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </>
  )
}

function Modal({
  title,
  close,
  children,
  busy,
}: {
  title: string
  close: () => void
  children: ReactNode
  busy: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="mb-5 flex items-center justify-between">
        <h2 id="dialog-title" className="text-xl font-semibold">
          {title}
        </h2>
        <button className="icon" aria-label="Close" disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}

type Editor = { type: 'add' } | { type: 'edit' | 'delete'; task: Task }
export default function Tasks({
  domain,
  tasks,
  back,
  reload,
  generate,
  generating,
}: {
  domain: Domain
  tasks: Task[]
  back?: () => void
  reload: () => Promise<void>
  generate: () => void
  generating: boolean
}) {
  const [filter, setFilter] = useState<(typeof filters)[number]>('All')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState('')
  const busy = generating || writing
  const current = editor && 'task' in editor ? editor.task : undefined
  const shown = tasks.filter((t) => filter === 'All' || t.is_completed === (filter === 'Completed'))
  const done = tasks.filter((t) => t.is_completed).length
  const counts = [tasks.length, tasks.length - done, done]

  function open(next: Editor | null) {
    setError('')
    setEditor(next)
  }
  async function commit(action: () => Promise<void>) {
    setWriting(true)
    setError('')
    try {
      await action()
      if (editor?.type === 'add') setFilter('All')
      setEditor(null)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setWriting(false)
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (editor?.type === 'delete') return void commit(() => changeTask(editor.task, 'delete'))
    const form = new FormData(e.currentTarget)
    const get = (name: string) => String(form.get(name) || '').trim()
    const fields: TaskFields = {
      title: get('title'),
      description: get('description'),
      deadline: get('deadline'),
      notes: get('notes'),
    }
    if (!fields.title || !fields.description || !fields.deadline) {
      setError('Enter a title, instructions and deadline.')
      return
    }
    void commit(() => writeTask(domain.id, fields, current))
  }
  return (
    <>
      {back && (
        <button className="link mb-5" disabled={busy} onClick={back}>
          <ArrowLeft />
          All domains
        </button>
      )}
      <div className="title-row">
        <div>
          <h1>{domain.name} checklist</h1>
          <p className="hint">
            {done} of {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'} completed
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="secondary" disabled={busy} onClick={generate}>
            <FileText />
            {generating ? 'Preparing…' : 'Generate Report'}
          </button>
          <button className="primary" disabled={busy} onClick={() => open({ type: 'add' })}>
            <Plus />
            Add task
          </button>
        </div>
      </div>
      <div role="group" aria-label="Filter tasks" className="filters">
        {filters.map((name, i) => (
          <button key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>
            {name} <span>{counts[i]}</span>
          </button>
        ))}
      </div>
      {error && !editor && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!shown.length ? (
        <div className="empty">
          <h2 className="text-base font-semibold">
            {!tasks.length ? 'No tasks yet' : 'No ' + filter.toLowerCase() + ' tasks'}
          </h2>
          <p className="hint">
            {!tasks.length
              ? 'Add the first task and describe how to complete it.'
              : 'Select All to see the full checklist.'}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-200 border-b border-slate-200">
          {shown.map((t) => (
            <li key={t.id} className="task">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={t.is_completed}
                  disabled={busy}
                  aria-label={(t.is_completed ? 'Mark pending: ' : 'Mark complete: ') + t.title}
                  onChange={() => commit(() => changeTask(t, 'toggle'))}
                />
                <Check aria-hidden="true" />
              </label>
              <div className="task-body">
                <h2 className="text-base font-semibold">{t.title}</h2>
                <p className="mt-1 whitespace-pre-wrap text-slate-600">
                  <Links text={t.description} />
                </p>
                {t.notes && (
                  <p className="mt-2 whitespace-pre-wrap text-slate-600">
                    <span className="font-medium text-slate-800">Notes · </span>
                    <Links text={t.notes} />
                  </p>
                )}
                {t.is_completed && (
                  <p className="mt-2 text-[13px] font-medium text-emerald-800">
                    Completed by {t.completed_by_name}
                  </p>
                )}
              </div>
              <div className="due">
                <CalendarDays />
                <span>
                  Due <time dateTime={t.deadline}>{format.format(new Date(t.deadline))}</time>
                </span>
              </div>
              <div className="task-buttons">
                <button
                  className="icon"
                  title="Edit task"
                  aria-label={'Edit ' + t.title}
                  disabled={busy}
                  onClick={() => open({ type: 'edit', task: t })}
                >
                  <Pencil />
                </button>
                <button
                  className="icon remove"
                  title="Delete task"
                  aria-label={'Delete ' + t.title}
                  disabled={busy}
                  onClick={() => open({ type: 'delete', task: t })}
                >
                  <Trash2 />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editor && (
        <Modal
          title={
            editor.type === 'add' ? 'Add task' : editor.type === 'edit' ? 'Edit task' : 'Delete task?'
          }
          busy={busy}
          close={() => open(null)}
        >
          <form onSubmit={save} className="grid gap-4">
            {editor.type === 'delete' ? (
              <p className="break-words">
                “{editor.task.title}” will be removed from the checklist and future guides. This cannot be
                undone.
              </p>
            ) : (
              <>
                <label>
                  Task title
                  <input
                    name="title"
                    required
                    maxLength={160}
                    defaultValue={current?.title}
                    placeholder="Enter a short task name"
                  />
                </label>
                <label>
                  Description and instructions
                  <textarea
                    name="description"
                    rows={4}
                    required
                    maxLength={4000}
                    defaultValue={current?.description}
                    placeholder="Explain what to do and how. Use a new line for each step."
                  />
                </label>
                <label>
                  Deadline
                  <input
                    name="deadline"
                    type="date"
                    required
                    min="0001-01-01"
                    max="9999-12-31"
                    defaultValue={current?.deadline}
                  />
                  <span className="help">Keep dates here so they stay out of the handover guide.</span>
                </label>
                <label>
                  Notes or resource links <span className="font-normal text-slate-500">(optional)</span>
                  <textarea
                    name="notes"
                    rows={2}
                    maxLength={2400}
                    defaultValue={current?.notes}
                    placeholder="Add a tip or paste a resource link"
                  />
                </label>
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="mt-2 flex justify-end gap-2">
              <button className="secondary" type="button" disabled={busy} onClick={() => open(null)}>
                Cancel
              </button>
              <button
                type="submit"
                className={editor.type === 'delete' ? 'danger' : 'primary'}
                disabled={busy}
              >
                {writing
                  ? 'Saving…'
                  : editor.type === 'add'
                    ? 'Add task'
                    : editor.type === 'edit'
                      ? 'Save changes'
                      : 'Delete task'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
