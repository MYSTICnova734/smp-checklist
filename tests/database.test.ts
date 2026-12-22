import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { addProfiles, asHead, openLocal } from '../scripts/local-db.ts'
import { generateAccounts } from '../scripts/accounts.ts'
import type { Source, Workspace } from '../shared/types.ts'

test('migration and domain seed, access policies, attribution and report limits', async (t) => {
  const { db, domains } = await openLocal()
  t.after(() => db.close())
  const people = generateAccounts(domains, 'test.example.org')
  const ids = await addProfiles(db, people)
  const club = ids.get('club_head')!
  const tech = ids.get('tech_head')!
  const design = ids.get('design_head')!
  const clubChecklist = domains.find((domain) => domain.slug === 'club_heads')!
  const military = domains.find((domain) => domain.slug === 'military_relations')!
  const militaryHead = ids.get('military_relations_head')!
  const read = async (id: string) =>
    (await asHead(db, id, 'select public.read_workspace() as data'))[0].data as Workspace
  const report = async (id: string, scope: string | null) =>
    (await asHead(db, id, 'select public.report_source($1) as data', [scope]))[0].data as Source
  const insert = (domain: string) =>
    asHead(
      db,
      tech,
      "insert into tasks(domain_id,title,description,deadline) values($1,'Build','Run the tests','2040-01-11') returning id",
      [domain],
    )
  await t.test('15 demo accounts, 15 club checklists and one scope per domain head', async () => {
    assert.equal(people.length, 15)
    assert.equal(new Set(people.map((a) => a.password)).size, 15)
    assert.equal((await read(club)).domains.length, 15)
    assert.equal(people[0].domain_id, null)
    for (const a of people.slice(1)) {
      const view = await read(ids.get(a.username)!)
      assert.equal(view.domains.length, 1)
      assert.equal(view.domains[0].id, a.domain_id)
    }
  })
  const [{ id }] = await insert(domains[0].id)
  await t.test(
    'club heads can manage the private checklist and domain heads cannot access it',
    async () => {
      const [{ id: clubTask }] = await asHead(
        db,
        club,
        "insert into tasks(domain_id,title,description,deadline) values($1,'Approve programme','Check the final schedule','2040-01-11') returning id",
        [clubChecklist.id],
      )
      const migration = readFileSync('supabase/migrations/002_club_heads_checklist.sql', 'utf8')
      await db.exec(migration)
      assert.equal(
        (await read(club)).domains.find((domain) => domain.name === 'Club Heads')?.id,
        clubChecklist.id,
      )
      assert.equal((await read(club)).tasks.find((task) => task.id === id)?.id, id)
      assert.equal(
        (await report(club, null)).find((domain) => domain.id === clubChecklist.id)?.tasks[0].id,
        clubTask,
      )
      assert.equal((await report(club, clubChecklist.id))[0].tasks[0].id, clubTask)
      assert(!(await read(tech)).domains.some((domain) => domain.id === clubChecklist.id))
      assert(!(await read(tech)).tasks.some((task) => task.id === clubTask))
      await assert.rejects(insert(clubChecklist.id))
      await assert.rejects(report(tech, clubChecklist.id))
      assert.deepEqual(
        await asHead(db, tech, 'update tasks set is_completed=true where id=$1 returning id', [clubTask]),
        [],
      )
      assert.deepEqual(
        await asHead(db, tech, 'delete from tasks where id=$1 returning id', [clubTask]),
        [],
      )
      assert.deepEqual(await asHead(db, club, 'delete from tasks where id=$1 returning id', [clubTask]), [
        { id: clubTask },
      ])
    },
  )
  await t.test('Military Relations migration is repeatable; own-domain CRUD, reports and isolation', async () => {
    assert(military)
    assert.equal(domains.filter((d) => d.name === 'Military Relations').length, 1)
    const [{ id: militaryTask }] = await asHead(db, militaryHead,
      "insert into tasks(domain_id,title,description,deadline) values($1,'Coordinate','Confirm the meeting','2040-01-11') returning id",
      [military.id])
    await db.exec(readFileSync('supabase/migrations/003_military_relations.sql', 'utf8'))
    assert.equal((await read(club)).domains.find((d) => d.name === 'Military Relations')?.id, military.id)
    assert.equal((await read(militaryHead)).domains[0].id, military.id)
    await asHead(db, militaryHead, "update tasks set title='Coordinate revised', is_completed=true where id=$1", [militaryTask])
    assert.equal((await read(militaryHead)).tasks[0].completed_by_name, 'Military Relations Head')
    assert.equal((await report(militaryHead, military.id))[0].tasks[0].title, 'Coordinate revised')
    const all = await report(club, null)
    assert.equal(all.length, 15)
    assert.equal(all.find((d) => d.id === military.id)?.tasks[0].id, militaryTask)
    assert.deepEqual((await read(tech)).tasks.filter((t) => t.domain_id === military.id), [])
    await assert.rejects(insert(military.id))
    await assert.rejects(report(tech, military.id))
    await assert.rejects(report(militaryHead, clubChecklist.id))
    await assert.rejects(report(militaryHead, null))
    assert.deepEqual(await asHead(db, tech, "update tasks set title='Blocked' where id=$1 returning id", [militaryTask]), [])
    assert.deepEqual(await asHead(db, tech, 'delete from tasks where id=$1 returning id', [militaryTask]), [])
    assert.deepEqual(await asHead(db, militaryHead, 'delete from tasks where id=$1 returning id', [militaryTask]), [{ id: militaryTask }])
  })
  await t.test('other domains cannot list, insert, update, move or delete tasks', async () => {
    assert.deepEqual((await read(design)).tasks, [])
    await assert.rejects(insert(domains[1].id))
    assert.deepEqual(await asHead(db, design, 'update tasks set is_completed=true returning id'), [])
    assert.deepEqual(await asHead(db, design, 'delete from tasks returning id'), [])
    await assert.rejects(asHead(db, tech, 'update tasks set domain_id=$1', [domains[1].id]))
  })
  await t.test('profiles and completion metadata cannot be forged', async () => {
    await assert.rejects(asHead(db, tech, "update profiles set role='club_head', domain_id=null"))
    await assert.rejects(asHead(db, tech, "update tasks set completed_by_name='Fake'"))
    await assert.rejects(asHead(db, tech, "update tasks set title='   '"))
    assert.equal((await read(tech)).tasks[0].id, id)
  })
  await t.test(
    'both states included, empty domains kept, no deadlines or identity in source',
    async () => {
      await insert(domains[0].id)
      await asHead(db, club, 'update tasks set is_completed=true where id=$1', [id])
      assert.equal((await read(tech)).tasks.find((t) => t.id === id)?.completed_by_name, 'Club Head')
      const guide = await report(club, null)
      assert.equal(guide.length, 15)
      assert.equal(guide[0].tasks.length, 2)
      assert.equal(guide[1].tasks.length, 0)
      assert.doesNotMatch(JSON.stringify(guide), /2040|completed|deadline|"Club Head"|created_at/)
      await assert.rejects(report(design, domains[0].id))
      await assert.rejects(report(tech, null))
      assert.equal((await report(tech, domains[0].id)).length, 1)
      await asHead(db, tech, 'update tasks set is_completed=false')
      assert.equal((await read(tech)).tasks[0].completed_by_name, null)
    },
  )
  await t.test('two immediate calls share the cooldown, another account has its own', async () => {
    const take = async (who: string) =>
      (await asHead(db, who, 'select public.claim_report_slot() ok'))[0].ok
    assert.deepEqual(await Promise.all([take(tech), take(tech), take(design)]), [true, false, true])
  })
})
