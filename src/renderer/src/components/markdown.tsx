import type { ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import remend from 'remend'
import { cn } from '@renderer/lib/utils'

type MdNode = { type: string; value?: string; children?: MdNode[] }

function htmlAsText() {
  const walk = (node: MdNode) => {
    if (node.type === 'html') node.type = 'text'
    node.children?.forEach(walk)
  }
  return walk
}

function ExternalLink({ href, children }: { href: string | undefined; children: ReactNode }) {
  if (href === undefined || !/^https?:\/\//i.test(href)) return <span>{children}</span>
  return (
    <a href={href} target="_blank" rel="noreferrer" className="break-all text-info underline underline-offset-2">
      {children}
    </a>
  )
}

const components: Components = {
  h1: ({ node: _node, ...p }) => <div {...p} className={cn('mt-3 font-semibold text-base', p.className)} />,
  h2: ({ node: _node, ...p }) => <div {...p} className={cn('mt-2.5 font-semibold', p.className)} />,
  h3: ({ node: _node, ...p }) => <div {...p} className={cn('mt-2 font-medium', p.className)} />,
  h4: ({ node: _node, ...p }) => <div {...p} className={cn('mt-2 font-medium', p.className)} />,
  h5: ({ node: _node, ...p }) => <div {...p} className={cn('mt-2 font-medium', p.className)} />,
  h6: ({ node: _node, ...p }) => <div {...p} className={cn('mt-2 font-medium', p.className)} />,
  p: ({ node: _node, ...p }) => <p {...p} className={cn('leading-relaxed', p.className)} />,
  ul: ({ node: _node, ...p }) => <ul {...p} className={cn('list-disc space-y-0.5 pl-5', p.className)} />,
  ol: ({ node: _node, ...p }) => <ol {...p} className={cn('list-decimal space-y-0.5 pl-5', p.className)} />,
  li: ({ node: _node, ...p }) => (
    <li {...p} className={cn('leading-relaxed [&>ol]:mt-0.5 [&>ul]:mt-0.5', p.className)} />
  ),
  strong: ({ node: _node, ...p }) => <strong {...p} className={cn('font-semibold', p.className)} />,
  a: ({ node: _node, href, children }) => <ExternalLink href={href}>{children}</ExternalLink>,
  img: ({ node: _node, src, alt }) => (
    <ExternalLink href={typeof src === 'string' ? src : undefined}>{alt || src}</ExternalLink>
  ),
  hr: () => <hr className="border-border" />,
  blockquote: ({ node: _node, ...p }) => (
    <blockquote {...p} className={cn('border-l-2 pl-3 text-muted-foreground', p.className)} />
  ),
  pre: ({ node: _node, ...p }) => (
    <pre
      {...p}
      className={cn(
        'overflow-x-auto rounded-md bg-foreground/[0.06] p-2.5 font-mono text-xs leading-relaxed [scrollbar-width:thin] [&>code]:break-normal [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-[1em]',
        p.className
      )}
    />
  ),
  code: ({ node: _node, ...p }) => (
    <code
      {...p}
      className={cn('break-words rounded bg-foreground/[0.06] px-1 py-0.5 font-mono text-[0.85em]', p.className)}
    />
  ),
  table: ({ node: _node, ...p }) => (
    <div className="overflow-x-auto [scrollbar-width:thin]">
      <table {...p} className={cn('w-full border-collapse text-xs', p.className)} />
    </div>
  ),
  th: ({ node: _node, ...p }) => (
    <th {...p} className={cn('border bg-foreground/[0.04] px-2 py-1 text-left font-medium', p.className)} />
  ),
  td: ({ node: _node, ...p }) => <td {...p} className={cn('border px-2 py-1 align-top', p.className)} />
}

export function Markdown({
  text,
  streaming = false,
  className
}: {
  text: string
  streaming?: boolean
  className?: string
}) {
  return (
    <div className={cn('min-w-0 space-y-2 break-words [&>*:first-child]:mt-0', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks, htmlAsText]} components={components}>
        {streaming ? remend(text) : text}
      </ReactMarkdown>
    </div>
  )
}
