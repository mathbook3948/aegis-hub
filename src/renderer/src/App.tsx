import { useState } from 'react'
import { AppSidebar, PAGES } from './components/app-sidebar'
import { Separator } from './components/ui/separator'
import { SidebarInset, SidebarProvider, SidebarTrigger } from './components/ui/sidebar'
import type { Route } from './lib/route'
import { Dashboard } from './pages/dashboard'
import { Findings } from './pages/findings'
import { ModelSettings } from './pages/model'
import { Scans } from './pages/scans'
import { ServerStatus } from './pages/server'
import { Targets } from './pages/targets'

export default function App() {
  const [route, setRoute] = useState<Route>({ page: 'dashboard' })

  return (
    <SidebarProvider>
      <AppSidebar current={route.page} navigate={setRoute} />
      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 rounded-t-xl border-b bg-background px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
          <span className="text-sm text-muted-foreground">{PAGES[route.page].title}</span>
        </header>
        <main className="flex-1 overflow-auto p-6">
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
      return <Targets navigate={navigate} />
    case 'scans':
      return <Scans key={route.scanId} scanId={route.scanId} navigate={navigate} />
    case 'findings':
      return <Findings />
    case 'model':
      return <ModelSettings />
    case 'server':
      return <ServerStatus />
  }
}
