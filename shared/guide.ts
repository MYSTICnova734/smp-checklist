import type { Guide, Section, Source, SourceTask } from './types.ts'

const labels = {
  overview: 'Overview',
  prepare: 'Before you start',
  steps: 'Instructions',
  check: 'Final checks',
  resources: 'Resources',
}
type Label = keyof typeof labels
type Plan = Array<{ id: string; labels: Label[] }>

export const countTasks = (source: Source) => source.reduce((n, d) => n + d.tasks.length, 0)

// The SQL projection excludes the deadline column. Also omit stand-alone deadline
// lines pasted into the instructions. Other free text stays under the head's control.
function lines(text: string) {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !/^(?:[-*•]\s*)?(?:deadline|due date|due by)\s*[:–-]/i.test(s))
}
export function modelInput(source: Source) {
  let n = 0
  return source
    .filter((d) => d.tasks.length)
    .map((d) => ({
      domain: d.name,
      tasks: d.tasks.map((t) => ({ id: 'T' + ++n, title: t.title, lines: lines(t.description) })),
    }))
}

// Accept only a permutation of existing IDs and one closed-vocabulary label per
// source line. All words, links and names in the guide come from the database.
export function validatePlan(value: unknown, source: Source): Plan {
  const invalid = () => {
    throw new Error('Invalid report structure')
  }
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1 || !('tasks' in value))
    throw new Error('Missing tasks')
  const tasks = value.tasks
  if (!Array.isArray(tasks) || tasks.length !== countTasks(source)) throw new Error('Incomplete report')
  const expected = new Map(source.flatMap((d) => d.tasks).map((t, i) => ['T' + (i + 1), t] as const))
  const plan: Plan = []
  for (const task of tasks) {
    if (
      !task ||
      typeof task !== 'object' ||
      Object.keys(task).length !== 2 ||
      typeof task.id !== 'string' ||
      !expected.has(task.id) ||
      !Array.isArray(task.labels) ||
      task.labels.length !== lines(expected.get(task.id)!.description).length ||
      task.labels.some((s: unknown) => typeof s !== 'string' || !Object.hasOwn(labels, s))
    )
      invalid()
    plan.push({ id: expected.get(task.id)!.id, labels: task.labels })
    expected.delete(task.id)
  }
  if (expected.size) invalid()
  return plan
}

function sections(task: SourceTask, plan?: Label[]) {
  const result: Section[] = []
  lines(task.description).forEach((line, i) => {
    const heading = plan ? labels[plan[i]] : 'Description and instructions'
    const prev = result.at(-1)
    if (prev?.heading === heading) prev.text += '\n' + line
    else result.push({ heading, text: line })
  })
  const notes = lines(task.notes).join('\n')
  if (notes) result.push({ heading: 'Notes and resources', text: notes })
  return result
}

export function buildGuide(source: Source, reason?: string, plan?: Plan): Guide {
  const order = new Map(plan?.map((t, i) => [t.id, { ...t, i }]))
  return {
    mode: plan ? 'ai' : 'direct',
    reason,
    chapters: source.map((d) => ({
      id: d.id,
      name: d.name,
      tasks: [...d.tasks]
        .sort((a, b) => (order.get(a.id)?.i ?? 0) - (order.get(b.id)?.i ?? 0))
        .map((t) => ({ id: t.id, title: t.title, sections: sections(t, order.get(t.id)?.labels) })),
    })),
  }
}
