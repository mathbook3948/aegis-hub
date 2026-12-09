import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from './ui/card'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="mb-4 gap-3 py-4">
      <CardHeader className="px-5">
        <CardTitle className="text-sm">
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-5">{children}</CardContent>
    </Card>
  )
}
