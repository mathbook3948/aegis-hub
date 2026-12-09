const MIGRATION_FILES = ['001_initial_schema'] as const

const sources = import.meta.glob('./migrations/*.sql', { query: '?raw', import: 'default', eager: true })

export interface Migration {
  version: number
  name: string
  sql: string
}

function load(file: string): Migration {
  const match = /^(\d{3})_([a-z0-9]+(?:_[a-z0-9]+)*)$/.exec(file)
  if (!match) throw new Error(`invalid migration filename: ${file}`)
  const sql = sources[`./migrations/${file}.sql`]
  if (typeof sql !== 'string') throw new Error(`missing migration file: ${file}.sql`)
  return { version: Number(match[1]), name: `${file}.sql`, sql }
}

export const migrations: Migration[] = MIGRATION_FILES.map(load)

const listed = new Set<string>(MIGRATION_FILES)
const unlisted = Object.keys(sources)
  .map((path) => path.replace('./migrations/', '').replace(/\.sql$/, ''))
  .filter((file) => !listed.has(file))

if (unlisted.length > 0) throw new Error(`unlisted migration files: ${unlisted.join(', ')}`)

migrations.forEach((migration, index) => {
  const previous = migrations[index - 1]
  if (previous && migration.version <= previous.version) {
    throw new Error(`migration versions must increase: ${migration.name}`)
  }
})
