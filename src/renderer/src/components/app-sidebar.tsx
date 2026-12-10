import { Bug, Cpu, LayoutDashboard, Settings, Target, type LucideIcon } from 'lucide-react'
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
  findings: Bug,
  model: Cpu,
  settings: Settings
}

const GROUPS: { label: 'features' | 'system'; pages: PageId[] }[] = [
  { label: 'features', pages: ['dashboard', 'targets', 'findings'] },
  { label: 'system', pages: ['model', 'settings'] }
]

export function AppSidebar({ current, navigate }: { current: PageId; navigate: Navigate }) {
  const { t } = useI18n()
  return (
    <Sidebar variant="inset">
      <SidebarHeader className="app-drag hidden mac:block mac:h-9" />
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
