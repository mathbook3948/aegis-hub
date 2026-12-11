import type { ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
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
  h1: ({ node: _node, ...p }) => <div className="mt-3 font-semibold text-base" {...p} />,
  h2: ({ node: _node, ...p }) => <div className="mt-2.5 font-semibold" {...p} />,
  h3: ({ node: _node, ...p }) => <div className="mt-2 font-medium" {...p} />,
  h4: ({ node: _node, ...p }) => <div className="mt-2 font-medium" {...p} />,
  h5: ({ node: _node, ...p }) => <div className="mt-2 font-medium" {...p} />,
  h6: ({ node: _node, ...p }) => <div className="mt-2 font-medium" {...p} />,
  p: ({ node: _node, ...p }) => <p className="leading-relaxed" {...p} />,
  ul: ({ node: _node, ...p }) => <ul className="list-disc space-y-0.5 pl-5" {...p} />,
  ol: ({ node: _node, ...p }) => <ol className="list-decimal space-y-0.5 pl-5" {...p} />,
  li: ({ node: _node, ...p }) => <li className="leading-relaxed [&>ol]:mt-0.5 [&>ul]:mt-0.5" {...p} />,
  strong: ({ node: _node, ...p }) => <strong className="font-semibold" {...p} />,
  a: ({ node: _node, href, children }) => <ExternalLink href={href}>{children}</ExternalLink>,
  img: ({ node: _node, src, alt }) => (
    <ExternalLink href={typeof src === 'string' ? src : undefined}>{alt || src}</ExternalLink>
  ),
  hr: () => <hr className="border-border" />,
  blockquote: ({ node: _node, ...p }) => <blockquote className="border-l-2 pl-3 text-muted-foreground" {...p} />,
  pre: ({ node: _node, ...p }) => (
    <pre
      className="overflow-x-auto rounded-md bg-foreground/[0.06] p-2.5 font-mono text-xs leading-relaxed [scrollbar-width:thin] [&>code]:break-normal [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-[1em]"
      {...p}
    />
  ),
  code: ({ node: _node, ...p }) => (
    <code className="break-words rounded bg-foreground/[0.06] px-1 py-0.5 font-mono text-[0.85em]" {...p} />
  ),
  table: ({ node: _node, ...p }) => (
    <div className="overflow-x-auto [scrollbar-width:thin]">
      <table className="w-full border-collapse text-xs" {...p} />
    </div>
  ),
  th: ({ node: _node, ...p }) => <th className="border bg-foreground/[0.04] px-2 py-1 text-left font-medium" {...p} />,
  td: ({ node: _node, ...p }) => <td className="border px-2 py-1 align-top" {...p} />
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
      <ReactMarkdown remarkPlugins={[remarkGfm, htmlAsText]} components={components}>
        {streaming ? remend(text) : text}
      </ReactMarkdown>
    </div>
  )
}
