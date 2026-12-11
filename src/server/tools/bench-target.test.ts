import { afterEach, describe, expect, test } from 'vitest'
import { startBenchTarget, type BenchTarget } from './bench-target'

let bench: BenchTarget | null = null

afterEach(async () => {
  await bench?.close()
  bench = null
})

const start = async (): Promise<string> => {
  bench = await startBenchTarget()
  return `http://127.0.0.1:${bench.port}`
}

describe('bench target', () => {
  test('plants the behaviors the scan should find', async () => {
    const url = await start()
    expect((await fetch(`${url}/`)).status).toBe(200)

    const reflected = await fetch(`${url}/search?q=<script>alert(1)</script>`)
    expect(await reflected.text()).toContain('<script>alert(1)</script>')

    const sqli = await fetch(`${url}/api/users?id=1'`)
    expect(sqli.status).toBe(500)
    expect(await sqli.text()).toContain('SQLITE_ERROR')

    const truthy = (await (await fetch(`${url}/api/users?id=1 AND 1=1`)).json()) as { users: unknown[] }
    const falsy = (await (await fetch(`${url}/api/users?id=1 AND 1=2`)).json()) as { users: unknown[] }
    expect(truthy.users).toHaveLength(1)
    expect(falsy.users).toHaveLength(0)

    const debug = (await (await fetch(`${url}/api/users?id=1&debug=true`)).json()) as { query?: string }
    expect(debug.query).toContain('SELECT')

    expect((await fetch(`${url}/api/orders/42`)).status).toBe(200)
    expect((await fetch(`${url}/admin`)).status).toBe(200)

    const login = await fetch(`${url}/login`, {
      method: 'POST',
      body: 'username=admin&password=admin',
      headers: { 'content-type': 'application/x-www-form-urlencoded' }
    })
    expect(login.status).toBe(200)
    expect(login.headers.get('set-cookie')).not.toContain('HttpOnly')

    const wrong = await fetch(`${url}/login`, {
      method: 'POST',
      body: 'username=admin&password=nope',
      headers: { 'content-type': 'application/x-www-form-urlencoded' }
    })
    expect(wrong.status).toBe(401)

    const traversal = await fetch(`${url}/files?name=../../../etc/passwd`)
    expect(await traversal.text()).toContain('root:x')

    expect((await fetch(`${url}/backup.zip`)).status).toBe(200)
    expect((await fetch(`${url}/.git/HEAD`)).status).toBe(200)

    const schema = await fetch(`${url}/graphql`, {
      method: 'POST',
      body: '{__schema{types{name}}}',
      headers: { 'content-type': 'application/json' }
    })
    expect(await schema.text()).toContain('SecretNote')

    const role = await fetch(`${url}/api/users/7`, { method: 'PUT', body: 'role=admin' })
    expect(await role.text()).toContain('"role":"admin"')
  })
})
