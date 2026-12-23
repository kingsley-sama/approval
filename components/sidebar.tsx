'use client'
import React from 'react'
import { Users, Settings, ChevronDown, LogOut, Folder, Archive, Globe, Orbit, Monitor } from 'lucide-react'
import { signOut } from '@/app/actions/auth'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup,
  SidebarGroupContent, SidebarHeader, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarTrigger,
} from '@/components/ui/sidebar'
import { isSupplier } from '@/lib/auth/roles'
interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

const adminNavItems: NavItem[] = [
  { title: 'Projects', href: '/projects', icon: Folder },
  { title: 'Websites', href: '/websites', icon: Monitor, badge: 'New' },
  { title: 'Panorama', href: '/panoramas', icon: Globe, badge: 'New' },
  { title: 'Tours', href: '/tours', icon: Orbit, badge: 'New' },
  { title: 'Team', href: '/projects/team', icon: Users },
  { title: 'Archive', href: '/projects/archive', icon: Archive, badge: 'Beta' },
  { title: 'Settings', href: '/projects/settings', icon: Settings },
]

const memberNavItems: NavItem[] = [
  { title: 'Projects', href: '/projects', icon: Folder },
  { title: 'Websites', href: '/websites', icon: Monitor, badge: 'New' },
  { title: 'Panorama', href: '/panoramas', icon: Globe, badge: 'New' },
  { title: 'Tours', href: '/tours', icon: Orbit, badge: 'New' },
  { title: 'Settings', href: '/projects/settings', icon: Settings },
]

// Suppliers are outside the company: they deliver tours and see nothing else.
// Hiding the rest is presentation only — the real boundary is the role check in
// each area's layout and the access check in every tour action.
const supplierNavItems: NavItem[] = [
  { title: 'Tours', href: '/tours', icon: Orbit },
  { title: 'Settings', href: '/projects/settings', icon: Settings },
]

/**
 * Deliberately not the whole `users` row.
 *
 * This is a client component, so every field named here is serialised into the
 * RSC payload and shipped to the browser. Passing the Drizzle row put the
 * bcrypt `passwordHash` in the HTML of every page that renders a sidebar.
 */
export interface SidebarUser {
  name: string | null
  email: string
  role: string
  avatarUrl: string | null
}

interface AppSidebarProps {
  user: SidebarUser | null
}


function getInitials(name?: string | null, email?: string | null) {
  if (name) {
    return name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()
  }
  return email?.[0]?.toUpperCase() ?? '?'
}

export default function AppSidebar({ user }: AppSidebarProps) {
  const pathname = usePathname()
  const navItems = user?.role === 'admin'
    ? adminNavItems
    : isSupplier(user?.role)
      ? supplierNavItems
      : memberNavItems

  const activeHref = navItems
    .filter(item => pathname === item.href || pathname.startsWith(item.href + '/'))
    .reduce<string | null>((best, item) => (
      best && best.length >= item.href.length ? best : item.href
    ), null)

  return (
    <Sidebar collapsible="icon" className="border-r border-border">
      {/* Header */}
      <SidebarHeader className="p-3">
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 flex items-center justify-center shrink-0 overflow-hidden">
            <Image
              src="/logo.png"
              alt="Company logo"
              width={36}
              height={36}
              className="object-contain h-full w-full"
            />
          </div>
          <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-muted text-muted-foreground text-xs font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
              — ExposéProfi
            </div>
          </div>
          <SidebarTrigger className="shrink-0 h-7 w-7 text-muted-foreground hover:text-foreground hover:bg-muted rounded-md transition-colors group-data-[collapsible=icon]:hidden" />
        </div>
      </SidebarHeader>

      {/* Navigation */}
      <SidebarContent className="px-2">
        {/* Expand trigger — only visible when collapsed to icon mode */}
        <div className="hidden group-data-[collapsible=icon]:flex justify-center py-2">
          <SidebarTrigger className="h-7 w-7 text-muted-foreground hover:text-foreground hover:bg-muted rounded-md transition-colors" />
        </div>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => {
                const isActive = item.href === activeHref
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild isActive={isActive} tooltip={item.title}>
                      <Link
                        href={item.href}
                        className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-primary/10 text-primary'
                            : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                        }`}
                      >
                        <item.icon className="h-[18px] w-[18px] shrink-0" />
                        <span>{item.title}</span>
                        {item.badge && (
                          <Badge
                            variant="secondary"
                            className="ml-auto text-[10px] px-1.5 py-0 h-5 bg-green-100 text-green-700 border-0 font-medium"
                          >
                            {item.badge}
                          </Badge>
                        )}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      {/* Footer */}
        {/* Footer */}
<SidebarFooter className="p-3 border-t border-border">
  {/* User profile */}
  <div className="flex items-center gap-3 p-2 rounded-xl group-data-[collapsible=icon]:justify-center ">
    <div className="relative shrink-0">
      <Avatar className="h-8 w-8 ring-2 ring-accent/20">
        {user?.avatarUrl && (
          <AvatarImage src={user.avatarUrl} alt={user.name ?? 'User'} />
        )}
        <AvatarFallback className="bg-accent/20 text-accent text-xs font-semibold">
          {getInitials(user?.name, user?.email)}
        </AvatarFallback>
      </Avatar>
      {/* Online indicator */}
      <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-green-500 ring-2 ring-background" />
    </div>
    <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
      {user?.name && (
        <p className="text-sm font-semibold text-foreground truncate">{user.name}</p>
      )}
      {user?.email && (
        <p className="text-xs text-muted-foreground truncate">{user.email}</p>
      )}
    </div>
  </div>

  {/* Logout */}
  <form action={signOut} className="mt-1">
    <button
      type="submit"
      className="flex items-center gap-3 px-3 py-2 text-muted-foreground hover:text-accent hover:bg-accent/10 transition-colors w-full rounded-lg text-sm font-medium group/logout"
    >
      <LogOut className="h-[18px] w-[18px] shrink-0 group-hover/logout:text-accent transition-colors" />
      <span className="group-data-[collapsible=icon]:hidden">Logout</span>
    </button>
  </form>
</SidebarFooter>
    </Sidebar>
  )
}