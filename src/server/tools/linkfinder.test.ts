import { describe, expect, test } from 'vitest'
import { extractEndpoints } from './linkfinder'

describe('linkfinder', () => {
  test('pulls API paths out of a script bundle and resolves them against its address', () => {
    const bundle = [
      'fetch("/api/v1/users?page=1");',
      "axios.post('/api/v1/orders/{id}/cancel')",
      'const u = `https://app.example.com/graphql`',
      'import("./chunks/admin.js")',
      'const logo = "/static/logo.png"',
      "const type = 'application/json'",
      'const cdn = "https://cdn.other.com/lib.js"',
      'const c = "// just a comment"',
      'import "react/jsx-runtime"',
      'const fmt = "dd/mm/yyyy"',
      'const v = "https://app.example.com/img/x.png?v=1"',
      'post("api/v2/login")'
    ].join('\n')
    expect(extractEndpoints(bundle, 'https://app.example.com/assets/main.js')).toEqual([
      'https://app.example.com/api/v1/users',
      'https://app.example.com/api/v1/orders/%7Bid%7D/cancel',
      'https://app.example.com/graphql',
      'https://app.example.com/assets/chunks/admin.js',
      'https://cdn.other.com/lib.js',
      'https://app.example.com/assets/api/v2/login'
    ])
  })
})
