import { Bug, Cpu, LayoutDashboard, Radar, Server, Settings, ShieldCheck, Target, type LucideIcon } from 'lucide-react'
import { useI18n } from '@renderer/i18n'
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

const ICONS: Record<PageId, LucideIcon> = {
  dashboard: LayoutDashboard,
  targets: Target,
  scans: Radar,
  findings: Bug,
  model: Cpu,
  server: Server,
  settings: Settings
}

const GROUPS: { label: 'features' | 'system'; pages: PageId[] }[] = [
  { label: 'features', pages: ['dashboard', 'targets', 'scans', 'findings'] },
  { label: 'system', pages: ['model', 'server', 'settings'] }
]

export function AppSidebar({ current, navigate }: { current: PageId; navigate: Navigate }) {
  const { t } = useI18n()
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
            <SidebarGroupLabel>{t.nav[group.label]}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.pages.map((id) => {
                  const Icon = ICONS[id]
                  return (
                    <SidebarMenuItem key={id}>
                      <SidebarMenuButton data-page={id} isActive={current === id} onClick={() => navigate(toPage(id))}>
                        <Icon />
                        <span>{t.nav[id]}</span>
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
