/// <reference types="vite/client" />

const sources = import.meta.glob<string>('./*.md', { query: '?raw', import: 'default', eager: true })

export interface Checklist {
  id: string
  title: string
  body: string
}

export const checklists: Checklist[] = Object.entries(sources)
  .map(([path, body]) => ({
    id: path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, ''),
    title: /^# (.+)$/m.exec(body)?.[1] ?? path,
    body
  }))
  .sort((a, b) => a.id.localeCompare(b.id))
