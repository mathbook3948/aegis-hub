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
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()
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

function seedFinding(db: AegisDb, projectId: number, targetId: number, fingerprint = 'fp-1'): number {
  return Number(
    db
      .prepare(
        'INSERT INTO finding (project_id, target_id, rule_id, fingerprint, severity, title) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(projectId, targetId, 'xss-1', fingerprint, 3, 'Reflected XSS').lastInsertRowid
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
      'evidence',
      'finding',
      'finding_occurrence',
      'project',
      'scan',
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

  test('rejects an out of range severity and an unknown status', () => {
    const db = open(dbPath())
    const projectId = seedProject(db)
    const targetId = seedTarget(db, projectId)
    const insert = db.prepare(
      'INSERT INTO finding (project_id, target_id, rule_id, fingerprint, severity, status, title) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    expect(() => insert.run(projectId, targetId, 'r', 'fp-sev', 9, 'open', 't')).toThrow()
    expect(() => insert.run(projectId, targetId, 'r', 'fp-status', 2, 'maybe', 't')).toThrow()
  })

  test('rejects a finding or scan whose target belongs to another project', () => {
    const db = open(dbPath())
    const targetId = seedTarget(db, seedProject(db))
    const otherProjectId = seedProject(db)
    expect(() => seedFinding(db, otherProjectId, targetId)).toThrow()
    const insertScan = db.prepare('INSERT INTO scan (project_id, target_id, profile) VALUES (?, ?, ?)')
    expect(() => insertScan.run(otherProjectId, targetId, 'web')).toThrow()
  })

  test('keeps one finding per fingerprint inside a project', () => {
    const db = open(dbPath())
    const projectId = seedProject(db)
    const targetId = seedTarget(db, projectId)
    seedFinding(db, projectId, targetId)
    expect(() => seedFinding(db, projectId, targetId)).toThrow()
  })

  test('cascades a project deletion through its data', () => {
    const db = open(dbPath())
    const projectId = seedProject(db)
    const targetId = seedTarget(db, projectId)
    const findingId = seedFinding(db, projectId, targetId)
    const scanId = Number(
      db.prepare('INSERT INTO scan (project_id, target_id, profile) VALUES (?, ?, ?)').run(projectId, targetId, 'web')
        .lastInsertRowid
    )
    const occurrenceId = Number(
      db.prepare('INSERT INTO finding_occurrence (finding_id, scan_id) VALUES (?, ?)').run(findingId, scanId)
        .lastInsertRowid
    )
    db.prepare(
      'INSERT INTO evidence (occurrence_id, kind, storage_path, sha256, size_bytes) VALUES (?, ?, ?, ?, ?)'
    ).run(occurrenceId, 'http', 'sha/abc', 'abc', 12)

    db.prepare('DELETE FROM project WHERE id = ?').run(projectId)

    for (const table of ['target', 'scan', 'finding', 'finding_occurrence', 'evidence']) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toMatchObject({ n: 0 })
    }
  })
})
