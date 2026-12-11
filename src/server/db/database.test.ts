import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, test } from 'vitest'
import { currentVersion, openDatabase, type AegisDb } from './index'
import { migrations } from './migrations'

const latest = Math.max(...migrations.map((m) => m.version))
const openDbs: AegisDb[] = []
const dirs: string[] = []

function dbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aegis-db-'))
  dirs.push(dir)
  return join(dir, 'aegis.db')
}

function open(path: string): AegisDb {
  const db = openDatabase(path)
  openDbs.push(db)
  return db
}

afterEach(() => {
  for (const db of openDbs.splice(0)) db.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tables(db: AegisDb): string[] {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
  return rows.map((row) => String((row as { name: string }).name))
}

function seedProject(db: AegisDb): number {
  return Number(db.prepare('INSERT INTO project (name) VALUES (?)').run('demo').lastInsertRowid)
}

function seedTarget(db: AegisDb, projectId: number): number {
  return Number(
    db
      .prepare('INSERT INTO target (project_id, kind, value) VALUES (?, ?, ?)')
      .run(projectId, 'url', 'https://example.test').lastInsertRowid
  )
}

describe('migrations', () => {
  test('are numbered NNN_snake_case.sql from 001 without gaps', () => {
    migrations.forEach((migration, index) => {
      expect(migration.name).toMatch(/^\d{3}_[a-z0-9]+(_[a-z0-9]+)*\.sql$/)
      expect(migration.version, migration.name).toBe(index + 1)
    })
  })
})

describe('openDatabase', () => {
  test('applies every migration and records the latest version', () => {
    const db = open(dbPath())
    expect(currentVersion(db)).toBe(latest)
  })

  test('creates the domain tables', () => {
    expect(tables(open(dbPath()))).toEqual([
      'agent_message',
      'asset',
      'attempt',
      'edge',
      'finding_triage',
      'intent_topic',
      'intent_topic_member',
      'llm_connection',
      'llm_role_chain',
      'llm_usage',
      'node',
      'owner_message',
      'project',
      'scan',
      'scan_run',
      'setting',
      'target'
    ])
  })

  test('skips applied migrations and keeps data when reopened', () => {
    const path = dbPath()
    seedProject(open(path))
    const second = open(path)
    expect(currentVersion(second)).toBe(latest)
    expect(second.prepare('SELECT COUNT(*) AS n FROM project').get()).toMatchObject({ n: 1 })
  })

  test('turns the old single model setting into a connection used by both roles', () => {
    const path = dbPath()
    const raw = new DatabaseSync(path)
    for (const migration of migrations.filter((m) => m.version < 5)) raw.exec(migration.sql)
    raw.exec('PRAGMA user_version = 4')
    const put = raw.prepare('INSERT INTO setting (key, value) VALUES (?, ?)')
    put.run('llm.provider', 'openai-compatible')
    put.run('llm.model', 'ignored-for-custom')
    put.run('llm.custom.model', 'qwen')
    put.run('llm.custom.baseUrl', 'http://127.0.0.1:11434/v1')
    put.run('llm.key.openai-compatible', 'enc:local')
    put.run('llm.key.anthropic', 'enc:ant')
    put.run('llm.keyhint.anthropic', 'abcd')
    raw.close()

    const db = open(path)
    expect(
      db.prepare('SELECT provider, model, base_url, api_key, key_hint FROM llm_connection ORDER BY id').all()
    ).toEqual([
      {
        provider: 'openai-compatible',
        model: 'qwen',
        base_url: 'http://127.0.0.1:11434/v1',
        api_key: 'enc:local',
        key_hint: null
      },
      { provider: 'anthropic', model: '', base_url: '', api_key: 'enc:ant', key_hint: 'abcd' }
    ])
    expect(db.prepare('SELECT role, connection_id FROM llm_role_chain WHERE position = 0 ORDER BY role').all()).toEqual(
      [
        { role: 'planner', connection_id: 1 },
        { role: 'worker', connection_id: 1 }
      ]
    )
    expect(db.prepare("SELECT COUNT(*) AS n FROM setting WHERE key LIKE 'llm.%'").get()).toMatchObject({ n: 0 })
  })

  test('keeps a stored OpenAI-compatible setup that was not the active provider', () => {
    const path = dbPath()
    const raw = new DatabaseSync(path)
    for (const migration of migrations.filter((m) => m.version < 5)) raw.exec(migration.sql)
    raw.exec('PRAGMA user_version = 4')
    const put = raw.prepare('INSERT INTO setting (key, value) VALUES (?, ?)')
    put.run('llm.provider', 'anthropic')
    put.run('llm.custom.model', 'qwen')
    put.run('llm.custom.baseUrl', 'http://127.0.0.1:11434/v1')
    put.run('llm.key.openai-compatible', 'enc:local')
    raw.close()
    const db = open(path)
    expect(db.prepare('SELECT provider, model, base_url FROM llm_connection ORDER BY id').all()).toEqual([
      { provider: 'anthropic', model: '', base_url: '' },
      { provider: 'openai-compatible', model: 'qwen', base_url: 'http://127.0.0.1:11434/v1' }
    ])
  })

  test('merges the scans of a target into one graph and keeps each scan as a run', () => {
    const path = dbPath()
    const raw = new DatabaseSync(path)
    raw.exec('PRAGMA foreign_keys = ON')
    for (const migration of migrations.filter((m) => m.version < 13)) raw.exec(migration.sql)
    raw.exec('PRAGMA user_version = 12')
    raw.exec(`
      INSERT INTO project (id, name) VALUES (1, 'demo');
      INSERT INTO target (id, project_id, kind, value, owner_confirmed_at) VALUES (1, 1, 'url', 'https://a.test', '2026-01-01T00:00:00.000Z');
      INSERT INTO scan (id, target_id, status, started_at) VALUES (1, 1, 'done', '2026-01-01T00:00:00.000Z');
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (1, 1, 'goal', 'met', 'g1');
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (2, 1, 'intent', 'done', 'recon');
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (3, 1, 'finding', 'confirmed', 'xss');
      INSERT INTO edge (src_id, rel, dst_id) VALUES (1, 'spawns', 2);
      INSERT INTO attempt (scan_id, node_id, tool, request_json, duration_ms) VALUES (1, 2, 'curl', '{}', 1);
      INSERT INTO scan (id, target_id, status, started_at, retest_of) VALUES (2, 1, 'failed', '2026-01-02T00:00:00.000Z', 3);
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (4, 2, 'goal', 'abandoned', 'g2');
      INSERT INTO node (id, scan_id, kind, state, title, payload_json) VALUES (5, 2, 'intent', 'blocked', 'retest', '{"retestOf":3}');
      INSERT INTO edge (src_id, rel, dst_id) VALUES (4, 'spawns', 5);
      UPDATE node SET state = 'done' WHERE id = 5;
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (6, 2, 'finding', 'confirmed', 'xss again');
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (7, 1, 'intent', 'running', 'cut off');
    `)
    raw.close()
    const db = open(path)
    expect(db.prepare('SELECT id, target_id FROM scan').all()).toEqual([{ id: 2, target_id: 1 }])
    expect(db.prepare('SELECT scan_id, status FROM scan_run ORDER BY id').all()).toEqual([
      { scan_id: 2, status: 'done' },
      { scan_id: 2, status: 'failed' }
    ])
    expect(db.prepare('SELECT id, kind, state FROM node ORDER BY id').all()).toEqual([
      { id: 1, kind: 'goal', state: 'open' },
      { id: 2, kind: 'intent', state: 'done' },
      { id: 3, kind: 'finding', state: 'confirmed' },
      { id: 5, kind: 'intent', state: 'done' },
      { id: 7, kind: 'intent', state: 'blocked' }
    ])
    expect(db.prepare('SELECT DISTINCT scan_id FROM node').all()).toEqual([{ scan_id: 2 }])
    expect(db.prepare('SELECT src_id, dst_id FROM edge ORDER BY dst_id').all()).toEqual([
      { src_id: 1, dst_id: 2 },
      { src_id: 1, dst_id: 5 }
    ])
    expect(
      db
        .prepare(
          "SELECT json_extract(payload_json, '$.verifies') AS v, json_extract(payload_json, '$.verdict.result') AS r FROM node WHERE id = 5"
        )
        .get()
    ).toEqual({ v: 3, r: 'reproduced' })
    expect(db.prepare('SELECT scan_id FROM attempt').all()).toEqual([{ scan_id: 2 }])
    expect(() => db.prepare('INSERT INTO scan (target_id) VALUES (1)').run()).toThrow()
  })

  test('turns links from an intent or a finding into derived_from and accepts several parents', () => {
    const path = dbPath()
    const raw = new DatabaseSync(path)
    raw.exec('PRAGMA foreign_keys = ON')
    for (const migration of migrations.filter((m) => m.version < 18)) raw.exec(migration.sql)
    raw.exec('PRAGMA user_version = 17')
    raw.exec(`
      INSERT INTO project (id, name) VALUES (1, 'demo');
      INSERT INTO target (id, project_id, kind, value, owner_confirmed_at) VALUES (1, 1, 'url', 'https://a.test', '2026-01-01T00:00:00.000Z');
      INSERT INTO scan (id, target_id) VALUES (1, 1);
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (1, 1, 'goal', 'open', 'g');
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (2, 1, 'intent', 'done', 'recon');
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (3, 1, 'intent', 'done', 'follow');
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (4, 1, 'fact', 'confirmed', 'f');
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (5, 1, 'finding', 'confirmed', 'x');
      INSERT INTO node (id, scan_id, kind, state, title) VALUES (6, 1, 'intent', 'open', 'verify');
      INSERT INTO edge (src_id, rel, dst_id) VALUES (1, 'spawns', 2), (2, 'spawns', 3), (2, 'yields', 4),
        (4, 'proves', 5), (5, 'spawns', 6);
    `)
    raw.close()
    const db = open(path)
    expect(db.prepare('SELECT src_id, rel, dst_id FROM edge ORDER BY src_id, dst_id').all()).toEqual([
      { src_id: 1, rel: 'spawns', dst_id: 2 },
      { src_id: 2, rel: 'derived_from', dst_id: 3 },
      { src_id: 2, rel: 'yields', dst_id: 4 },
      { src_id: 4, rel: 'proves', dst_id: 5 },
      { src_id: 5, rel: 'derived_from', dst_id: 6 }
    ])
    db.prepare("INSERT INTO edge (src_id, rel, dst_id) VALUES (4, 'derived_from', 3), (5, 'derived_from', 3)").run()
    expect(db.prepare('SELECT COUNT(*) AS n FROM edge WHERE dst_id = 3').get()).toEqual({ n: 3 })
    expect(() => db.prepare("INSERT INTO edge (src_id, rel, dst_id) VALUES (4, 'informs', 6)").run()).toThrow()
  })

  test.each([
    ['both', ['016_retest_status.sql', '016_drop_scan_request_cap.sql']],
    ['only the retest one', ['016_retest_status.sql']],
    ['only the request cap one', ['016_drop_scan_request_cap.sql']]
  ])('a database that ran %s of the two old 016 migrations ends up with both', (_label, ran) => {
    const path = dbPath()
    const raw = new DatabaseSync(path)
    for (const migration of migrations.filter((m) => m.version < 16)) raw.exec(migration.sql)
    const sql = {
      '016_retest_status.sql': migrations.find((m) => m.name === '016_retest_status.sql')?.sql ?? '',
      '016_drop_scan_request_cap.sql': migrations.find((m) => m.name === '017_drop_scan_request_cap.sql')?.sql ?? ''
    }
    for (const name of ran) raw.exec(sql[name as keyof typeof sql])
    raw.exec('PRAGMA user_version = 16')
    raw.close()
    const db = open(path)
    expect(currentVersion(db)).toBe(migrations.at(-1)?.version)
    const columns = (table: string) =>
      (db.prepare('SELECT name FROM pragma_table_info(?)').all(table) as { name: string }[]).map((c) => c.name)
    expect(columns('finding_triage')).toContain('retest_id')
    expect(columns('target')).not.toContain('max_requests_per_scan')
  })

  test('drops the ownership timestamp and the targets that never had one', () => {
    const path = dbPath()
    const raw = new DatabaseSync(path)
    for (const migration of migrations.filter((m) => m.version < 20)) raw.exec(migration.sql)
    raw.exec("INSERT INTO project (name) VALUES ('demo')")
    raw.exec(
      `INSERT INTO target (project_id, kind, value, owner_confirmed_at) VALUES
         (1, 'host', 'kept.example.com', '2026-01-01T00:00:00.000Z'),
         (1, 'host', 'never.example.com', NULL)`
    )
    raw.exec('PRAGMA user_version = 19')
    raw.close()
    const db = open(path)
    const columns = (db.prepare("SELECT name FROM pragma_table_info('target')").all() as { name: string }[]).map(
      (c) => c.name
    )
    expect(columns).not.toContain('owner_confirmed_at')
    expect(db.prepare('SELECT value FROM target').all()).toEqual([{ value: 'kept.example.com' }])
  })

  test('drops the open ports found on URL targets and keeps those of host targets', () => {
    const path = dbPath()
    const raw = new DatabaseSync(path)
    for (const migration of migrations.filter((m) => m.version < 22)) raw.exec(migration.sql)
    raw.exec("INSERT INTO project (name) VALUES ('demo')")
    raw.exec(
      `INSERT INTO target (project_id, kind, value) VALUES
         (1, 'url', 'https://app.example.com/'),
         (1, 'host', 'box.example.com')`
    )
    raw.exec(
      `INSERT INTO asset (target_id, kind, key) VALUES
         (1, 'port', '8081'), (1, 'tls', '443'), (2, 'port', '22')`
    )
    raw.exec('PRAGMA user_version = 21')
    raw.close()
    const db = open(path)
    expect(db.prepare('SELECT target_id, kind, key FROM asset ORDER BY id').all()).toEqual([
      { target_id: 1, kind: 'tls', key: '443' },
      { target_id: 2, kind: 'port', key: '22' }
    ])
  })

  test('refuses a database written by a newer app version', () => {
    const path = dbPath()
    const raw = new DatabaseSync(path)
    raw.exec(`PRAGMA user_version = ${latest + 1}`)
    raw.close()
    expect(() => open(path)).toThrow(/newer than this app supports/)
  })

  test('enforces foreign keys', () => {
    const db = open(dbPath())
    const insert = db.prepare('INSERT INTO target (project_id, kind, value) VALUES (?, ?, ?)')
    expect(() => insert.run(999, 'url', 'https://example.test')).toThrow()
  })

  test('rejects an unknown target kind', () => {
    const db = open(dbPath())
    const projectId = seedProject(db)
    const insert = db.prepare('INSERT INTO target (project_id, kind, value) VALUES (?, ?, ?)')
    expect(() => insert.run(projectId, 'repo', 'nope')).toThrow()
  })

  test('keeps target values unique inside a project', () => {
    const db = open(dbPath())
    const projectId = seedProject(db)
    seedTarget(db, projectId)
    expect(() => seedTarget(db, projectId)).toThrow()
  })

  test('cascades a project deletion into its targets', () => {
    const db = open(dbPath())
    const projectId = seedProject(db)
    seedTarget(db, projectId)

    db.prepare('DELETE FROM project WHERE id = ?').run(projectId)

    expect(db.prepare('SELECT COUNT(*) AS n FROM target').get()).toMatchObject({ n: 0 })
  })
})
