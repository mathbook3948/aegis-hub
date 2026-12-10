import { DatabaseSync } from 'node:sqlite'
import { migrations } from './migrations'

export type AegisDb = DatabaseSync

export function openDatabase(path: string): AegisDb {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA busy_timeout = 5000')
  migrate(db)
  return db
}

export function currentVersion(db: AegisDb): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
  return row?.user_version ?? 0
}

const SETTLED: Record<string, (db: AegisDb) => boolean> = {
  '016_retest_status.sql': (db) => hasColumn(db, 'finding_triage', 'retest_id'),
  '017_drop_scan_request_cap.sql': (db) => !hasColumn(db, 'target', 'max_requests_per_scan')
}

function hasColumn(db: AegisDb, table: string, column: string): boolean {
  return db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, column) !== undefined
}

export function migrate(db: AegisDb): void {
  const from = currentVersion(db)
  const latest = migrations.at(-1)?.version ?? 0
  if (from > latest) {
    throw new Error(`database version ${from} is newer than this app supports (${latest})`)
  }
  for (const migration of migrations) {
    const settled = SETTLED[migration.name]
    if (settled ? settled(db) : migration.version <= from) continue
    db.exec('BEGIN')
    try {
      db.exec(migration.sql)
      db.exec(`PRAGMA user_version = ${Math.max(migration.version, currentVersion(db))}`)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}
