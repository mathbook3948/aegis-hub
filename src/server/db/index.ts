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

export function migrate(db: AegisDb): void {
  const from = currentVersion(db)
  const latest = migrations.at(-1)?.version ?? 0
  if (from > latest) {
    throw new Error(`database version ${from} is newer than this app supports (${latest})`)
  }
  for (const migration of migrations) {
    if (migration.version <= from) continue
    db.exec('BEGIN')
    try {
      db.exec(migration.sql)
      db.exec(`PRAGMA user_version = ${migration.version}`)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}
