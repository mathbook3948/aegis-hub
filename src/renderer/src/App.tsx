import { useState } from 'react'
import { AppSidebar } from './components/app-sidebar'
import { ServerIndicator } from './components/server-indicator'
import { Separator } from './components/ui/separator'
import { SidebarInset, SidebarProvider, SidebarTrigger, useSidebar } from './components/ui/sidebar'
import { useI18n } from './i18n'
import type { Route } from './lib/route'
import { Dashboard } from './pages/dashboard'
import { Findings } from './pages/findings'
import { ModelSettings } from './pages/model'
import { Settings } from './pages/settings'
import { Targets } from './pages/targets'

function AppHeader({ title }: { title: string }) {
  const { state, isMobile } = useSidebar()
  return (
    <header
      data-sidebar-state={isMobile ? 'collapsed' : state}
      className="app-drag sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 rounded-t-xl border-b bg-background px-4 mac:data-[sidebar-state=collapsed]:pl-22"
    >
      <SidebarTrigger className="app-no-drag -ml-1" />
      <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
      <span className="text-sm text-muted-foreground">{title}</span>
      <ServerIndicator />
    </header>
  )
}

export default function App() {
  const [route, setRoute] = useState<Route>({ page: 'dashboard' })
  const { t } = useI18n()

  return (
    <SidebarProvider>
      <AppSidebar current={route.page} navigate={setRoute} />
      <SidebarInset className="h-svh min-w-0 overflow-hidden md:peer-data-[variant=inset]:h-[calc(100svh-1rem)]">
        <AppHeader title={t.nav[route.page]} />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto p-6">
          <PageView route={route} navigate={setRoute} />
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}

function PageView({ route, navigate }: { route: Route; navigate: (route: Route) => void }) {
  switch (route.page) {
    case 'dashboard':
      return <Dashboard navigate={navigate} />
    case 'targets':
      return (
        <Targets
          key={`${route.targetId}:${route.nodeId ?? ''}`}
          targetId={route.targetId}
          nodeId={route.nodeId ?? null}
          navigate={navigate}
        />
      )
    case 'findings':
      return <Findings key={route.findingId} findingId={route.findingId} navigate={navigate} />
    case 'model':
      return <ModelSettings />
    case 'settings':
      return <Settings />
  }
}
