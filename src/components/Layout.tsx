import type { ReactNode } from 'react';
import {
  CalendarDays,
  HardDrive,
  LayoutDashboard,
  Lightbulb,
  Megaphone,
  Settings,
  Shapes,
  X,
  type LucideIcon,
} from 'lucide-react';
import { navigate, type Route } from '../lib/router';
import { useStore, useWorkspace, type StorageNotice } from '../state/store';
import { cx } from './ui';

interface NavItem {
  route: Route;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
}

const NAV: NavItem[] = [
  { route: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { route: 'calendar', label: 'Content Calendar', shortLabel: 'Calendar', icon: CalendarDays },
  { route: 'ideas', label: 'Content Ideas', shortLabel: 'Ideas', icon: Lightbulb },
  { route: 'pillars', label: 'Content Pillars', shortLabel: 'Pillars', icon: Shapes },
  { route: 'campaigns', label: 'Campaigns', shortLabel: 'Campaigns', icon: Megaphone },
  { route: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

export function Logo({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  return (
    <span className="flex items-center gap-2.5">
      <span
        className={cx(
          'flex size-9 items-center justify-center rounded-xl',
          tone === 'dark'
            ? 'bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-brand'
            : 'bg-white/15 text-white ring-1 ring-white/25',
        )}
      >
        <CalendarDays className="size-[18px]" aria-hidden />
      </span>
      <span className="leading-tight">
        <span
          className={cx(
            'block font-display text-[15px] font-extrabold tracking-tight',
            tone === 'dark' ? 'text-ink-900' : 'text-white',
          )}
        >
          SocialVert
        </span>
        <span
          className={cx('block text-[11px] font-medium', tone === 'dark' ? 'text-ink-500' : 'text-white/70')}
        >
          Content Calendar
        </span>
      </span>
    </span>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase() || '?';
}

const NOTICE_TEXT: Record<Exclude<StorageNotice, null>, string> = {
  'reset-after-corruption':
    "The calendar saved in this browser couldn't be read, so a fresh one was started. Nothing was sent anywhere.",
  repaired: "Some saved items couldn't be read and were skipped. The rest of your calendar is intact.",
  unavailable:
    "This browser is blocking storage (private browsing can do this), so your calendar can't be saved. It will be lost when you close the tab.",
  quota: "This browser's storage is full, so recent changes couldn't be saved. Remove some entries and try again.",
};

export function StorageBanner() {
  const { notice, dismissNotice } = useStore();
  if (!notice) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 md:px-8"
    >
      <HardDrive className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p className="flex-1">{NOTICE_TEXT[notice]}</p>
      <button
        type="button"
        onClick={dismissNotice}
        aria-label="Dismiss"
        className="-m-1 rounded-lg p-1 hover:bg-amber-100"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  const { profile } = useWorkspace();
  const mobileNav = NAV.filter((item) => item.route !== 'settings');

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-ink-200/70 bg-white lg:flex">
        <div className="px-5 pt-6 pb-5">
          <Logo />
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3" aria-label="Main">
          {NAV.map((item) => {
            const active = route === item.route;
            return (
              <a
                key={item.route}
                href={`#/${item.route}`}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition',
                  active ? 'bg-brand-50 text-brand-700' : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900',
                )}
              >
                <item.icon
                  className={cx(
                    'size-[18px] transition',
                    active ? 'text-brand-600' : 'text-ink-400 group-hover:text-ink-600',
                  )}
                  aria-hidden
                />
                {item.label}
              </a>
            );
          })}
        </nav>
        <div className="p-3">
          <div className="rounded-2xl bg-ink-50 p-3 ring-1 ring-ink-200/70">
            <div className="flex items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                {initials(profile.fullName)}
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[13px] font-bold text-ink-900">
                  {profile.brandName || profile.fullName}
                </span>
                <span className="block truncate text-xs text-ink-500">{profile.fullName}</span>
              </span>
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-snug text-ink-500">
              <HardDrive className="mt-px size-3 shrink-0" aria-hidden />
              <span>
                Saved in this browser only.{' '}
                <a href="#/privacy" className="font-semibold text-brand-700 hover:underline">
                  Privacy
                </a>
              </span>
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile / tablet top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-ink-200/70 bg-white/90 px-4 backdrop-blur lg:hidden">
        <a href="#/dashboard" aria-label="SocialVert Content Calendar, dashboard">
          <Logo />
        </a>
        <button
          type="button"
          onClick={() => navigate('settings')}
          aria-label="Settings"
          aria-current={route === 'settings' ? 'page' : undefined}
          className={cx(
            'flex size-10 items-center justify-center rounded-xl transition',
            route === 'settings' ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-100',
          )}
        >
          <Settings className="size-5" aria-hidden />
        </button>
      </header>

      <div className="lg:pl-64">
        <StorageBanner />
        <main className="mx-auto w-full max-w-[1280px] px-4 pt-6 pb-28 md:px-8 md:pt-8 lg:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile / tablet bottom navigation */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-ink-200/70 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <ul className="mx-auto flex max-w-xl">
          {mobileNav.map((item) => {
            const active = route === item.route;
            return (
              <li key={item.route} className="flex-1">
                <a
                  href={`#/${item.route}`}
                  aria-current={active ? 'page' : undefined}
                  className={cx(
                    'flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition',
                    active ? 'text-brand-700' : 'text-ink-500',
                  )}
                >
                  <span
                    className={cx(
                      'flex h-7 w-12 items-center justify-center rounded-full transition',
                      active && 'bg-brand-100',
                    )}
                  >
                    <item.icon className="size-5" aria-hidden />
                  </span>
                  {item.shortLabel}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
