import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Packer } from 'docx'
import { unzipSync, strFromU8 } from 'fflate'
import { generate, reportHandler } from '../server/report.ts'
import { buildGuide, modelInput, validatePlan } from '../shared/guide.ts'
import { createDocument } from '../src/document.ts'
import type { Source } from '../shared/types.ts'

const domainId = randomUUID()
const source: Source = [
  {
    id: domainId,
    name: 'Tech',
    tasks: [
      {
        id: randomUUID(),
        title: 'Prepare the page',
        description: 'Get the copy.\nCheck the links.\nDeadline: 2040-07-12',
        notes: 'https://example.org/guide',
      },
      { id: randomUUID(), title: 'Test the form', description: 'Check the fields.', notes: '' },
    ],
  },
  { id: randomUUID(), name: 'Stage & Infra', tasks: [] },
]
const first = { id: 'T1', labels: ['prepare', 'check'] }
const second = { id: 'T2', labels: ['steps'] }
const plan = { tasks: [second, first] }
const env = {
  LLM_BASE_URL: 'https://model.example.org/v1/',
  LLM_API_KEY: randomUUID(),
  LLM_MODEL: 'test-model',
  SUPABASE_URL: 'https://project.example.org',
  SUPABASE_PUBLISHABLE_KEY: 'public-test',
}
const allow = async () => true
const completion = (content: unknown) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] })

test('AI organizes all tasks and sections while original names, wording and notes stay intact', async () => {
  const sent: string[] = []
  const guide = await generate(source, env, allow, async (url, options) => {
    sent.push(String(url))
    const input = JSON.parse(String(options!.body))
    assert.equal(input.response_format.type, 'json_object')
    assert.equal(input.model, env.LLM_MODEL)
    assert.deepEqual(JSON.parse(input.messages[1].content), modelInput(source))
    assert.doesNotMatch(input.messages[1].content, /2040|deadline|example.org|completed/i)
    assert(!input.messages[1].content.includes(source[0].tasks[0].id))
    return completion(plan)
  })
  assert.deepEqual(sent, ['https://model.example.org/v1/chat/completions'])
  assert.equal(guide.mode, 'ai')
  assert.equal(guide.chapters.length, 2)
  assert.equal(guide.chapters[0].tasks[0].title, 'Test the form')
  assert.deepEqual(
    guide.chapters[0].tasks[1].sections.map((s) => s.heading),
    ['Before you start', 'Final checks', 'Notes and resources'],
  )
  assert(!JSON.stringify(guide).includes(env.LLM_API_KEY))
  assert(JSON.stringify(guide).includes('https://example.org/guide'))
})
test('invalid structure, invented prose, dropped or duplicate IDs fail validation', () => {
  for (const bad of [
    null,
    [],
    { tasks: [] },
    { tasks: [first, first] },
    { tasks: [first, { ...second, id: 'T3' }] },
    { tasks: [{ ...first, description: 'fabricated' }, second] },
    { tasks: [first, { ...second, labels: ['constructor'] }] },
    { tasks: [first, { ...second, labels: ['fake'] }] },
    { tasks: [first, { ...second, labels: [] }] },
    { tasks: [first, second], comment: 'unsupported' },
  ])
    assert.throws(() => validatePlan(bad, source))
})
test('no key, no tasks, oversized guide, invalid URL and cooldown skip the provider', async () => {
  let count = 0
  const send = async () => {
    count++
    return completion(plan)
  }
  const direct = await generate(source, {}, allow, send)
  assert.equal(direct.mode, 'direct')
  assert.equal(direct.chapters[0].tasks.length, 2)
  const empty = await generate([source[1]], env, allow, send)
  assert.match(empty.reason!, /No tasks/)
  const big = [{ ...source[0], tasks: Array.from({ length: 101 }, () => source[0].tasks[0]) }]
  assert.equal((await generate(big, env, allow, send)).chapters[0].tasks.length, 101)
  assert.equal(
    (await generate(source, { ...env, LLM_BASE_URL: 'http://insecure.example.org' }, allow, send)).mode,
    'direct',
  )
  assert.match((await generate(source, env, async () => false, send)).reason!, /minute/)
  assert.equal(count, 0)
})
for (const status of [401, 403, 429, 500]) {
  test('provider ' + status + ' returns the full editable non-AI guide', async () => {
    const guide = await generate(
      source,
      env,
      allow,
      async () => new Response(env.LLM_API_KEY, { status }),
    )
    assert.equal(guide.mode, 'direct')
    assert(!JSON.stringify(guide).includes(env.LLM_API_KEY))
    assert.deepEqual(guide.chapters, buildGuide(source).chapters)
  })
}
test('malformed JSON, partial answers and network failures fall back', async () => {
  for (const send of [
    async () => new Response('broken'),
    async () => completion({ tasks: [first] }),
    async () => {
      throw new TypeError('network')
    },
    async () => Response.json({ choices: [] }),
  ])
    assert.equal((await generate(source, env, allow, send)).mode, 'direct')
})
test('timeout aborts the upstream request and leaves the stored guide available', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = generate(
    source,
    env,
    allow,
    async (_url, options) =>
      new Promise<Response>((_resolve, reject) => {
        options!.signal!.addEventListener('abort', () => reject(new Error('timeout')))
      }),
  )
  await Promise.resolve()
  t.mock.timers.tick(18001)
  const guide = await pending
  assert.match(guide.reason!, /timed out/)
  assert.equal(guide.chapters[0].tasks.length, 2)
})
test('edited Word output has headings, safe links and page fields, never checklist metadata', async () => {
  const guide = buildGuide(source, undefined, validatePlan(plan, source))
  guide.chapters[0].tasks[0].sections[0].text = 'An edited instruction'
  const data = unzipSync(await Packer.toBuffer(createDocument(guide.chapters)))
  const xml = strFromU8(data['word/document.xml'])
  assert.match(xml, /An edited instruction/)
  assert.match(xml, /Stage &amp; Infra/)
  assert.match(xml, /No tasks recorded/)
  assert.doesNotMatch(xml, /deadline|2040|completed_by|is_completed/i)
  assert.match(strFromU8(data['word/_rels/document.xml.rels']), /https:\/\/example.org\/guide/)
  assert.match(strFromU8(data['word/footer1.xml']), /NUMPAGES/)
})
const request = (body: unknown, auth = true) =>
  new Request('https://test.example.org/api/report', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { Authorization: 'Bearer local-token' } : {}),
    },
    body: JSON.stringify(body),
  })
test('endpoint rejects unauthenticated, invalid and unauthorized scopes before any model call', async () => {
  const urls: string[] = []
  const send: typeof fetch = async (url) => {
    urls.push(String(url))
    return String(url).endsWith('/user')
      ? Response.json({ id: randomUUID() })
      : new Response(null, { status: 403 })
  }
  assert.equal((await reportHandler(request({ domainId }, false), env, send)).status, 401)
  assert.equal((await reportHandler(request({ domainId: 'nonsense' }), env, send)).status, 400)
  assert.equal((await reportHandler(request({ domainId, tasks: ['invented'] }), env, send)).status, 400)
  assert.equal(urls.length, 0)
  assert.equal((await reportHandler(request({ domainId: null }), env, send)).status, 403)
  assert.equal(urls.length, 2)
  assert(urls.every((url) => url.startsWith(env.SUPABASE_URL)))
})
test('endpoint sends only the user token to the DB and only the provider key to the model', async () => {
  const calls: string[] = []
  const response = await reportHandler(request({ domainId: null }), env, async (url, opts) => {
    const path = new URL(String(url)).pathname
    calls.push(path)
    const auth = new Headers(opts?.headers).get('Authorization')
    if (path.endsWith('/completions')) {
      assert.equal(auth, 'Bearer ' + env.LLM_API_KEY)
      assert.equal(new Headers(opts?.headers).get('apikey'), null)
      return completion(plan)
    }
    assert.equal(auth, 'Bearer local-token')
    if (path.endsWith('/user')) return Response.json({ id: randomUUID() })
    if (path.endsWith('report_source')) return Response.json(source)
    return Response.json(true)
  })
  assert.equal(response.status, 200)
  assert.equal(((await response.json()) as { mode: string }).mode, 'ai')
  assert.equal(calls.length, 4)
})
