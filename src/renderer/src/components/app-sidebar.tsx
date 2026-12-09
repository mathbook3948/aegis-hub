import { Bug, Cpu, LayoutDashboard, Radar, Server, ShieldCheck, Target, type LucideIcon } from 'lucide-react'
import { type Navigate, type PageId, toPage } from '@renderer/lib/route'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem
} from './ui/sidebar'

export const PAGES: Record<PageId, { title: string; icon: LucideIcon }> = {
  dashboard: { title: 'Dashboard', icon: LayoutDashboard },
  targets: { title: 'Targets', icon: Target },
  scans: { title: 'Scans', icon: Radar },
  findings: { title: 'Findings', icon: Bug },
  model: { title: 'Model', icon: Cpu },
  server: { title: 'Server', icon: Server }
}

const GROUPS: { label: string; pages: PageId[] }[] = [
  { label: 'Features', pages: ['dashboard', 'targets', 'scans', 'findings'] },
  { label: 'System', pages: ['model', 'server'] }
]

export function AppSidebar({ current, navigate }: { current: PageId; navigate: Navigate }) {
  return (
    <Sidebar variant="inset">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <div className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck className="size-4" />
          </div>
          <h1 className="text-base font-semibold tracking-tight">Aegis Hub</h1>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {GROUPS.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.pages.map((id) => {
                  const { title, icon: Icon } = PAGES[id]
                  return (
                    <SidebarMenuItem key={id}>
                      <SidebarMenuButton isActive={current === id} onClick={() => navigate(toPage(id))}>
                        <Icon />
                        <span>{title}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
    </Sidebar>
  )
}
