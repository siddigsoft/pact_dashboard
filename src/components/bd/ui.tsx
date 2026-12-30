// The shared look of the BD Pipeline screens: the Executive & SMT design, plus loading states.
import { useState } from 'react';
import { ChevronDown, FilterX, Loader2, type LucideIcon } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export const selectClass = 'h-8 rounded-md border border-input bg-background px-2 text-xs';
export const tableHead = 'bg-slate-50 text-left text-[11px] uppercase tracking-wide text-[#0F2041] dark:bg-muted dark:text-foreground';

const TONES = {
  navy: ['border-slate-200 bg-white dark:border-border dark:bg-card', 'text-[#0F2041] dark:text-foreground', 'bg-[#1D3461]'],
  teal: ['border-teal-200 bg-teal-50/60 dark:border-teal-900 dark:bg-teal-950/40', 'text-teal-800 dark:text-teal-200', 'bg-teal-600'],
  green: ['border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/40', 'text-emerald-800 dark:text-emerald-200', 'bg-emerald-600'],
  red: ['border-rose-200 bg-rose-50/60 dark:border-rose-900 dark:bg-rose-950/40', 'text-rose-800 dark:text-rose-200', 'bg-rose-600'],
  amber: ['border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/40', 'text-amber-800 dark:text-amber-200', 'bg-amber-500'],
} as const;

export function Kpi({ label, value, note, icon: Icon, tone, bar, onClick, active }: {
  label: string; value: string | number; note: string; icon: LucideIcon; tone: keyof typeof TONES; bar?: number | null; onClick?: () => void; active?: boolean;
}) {
  const [box, text, fill] = TONES[tone];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag {...(onClick ? { type: 'button' as const, onClick, 'aria-pressed': active } : {})}
      className={cn('rounded-xl border p-4 text-left shadow-sm', onClick && 'transition hover:shadow-md', active && 'ring-2 ring-teal-600', box)}>
      <div className="flex items-start justify-between gap-2">
        <p className={cn('text-xs font-medium', text)}>{label}</p>
        <Icon className={cn('h-4 w-4', text)} />
      </div>
      <p className={cn('mt-1 text-2xl font-bold', text)}>{value}</p>
      {bar !== undefined && <div className="mt-1 h-1.5 rounded bg-slate-200/70 dark:bg-white/10"><div className={cn('h-1.5 rounded transition-all duration-500', fill)} style={{ width: `${bar ?? 0}%` }} /></div>}
      <p className="mt-1 text-[11px] text-muted-foreground">{note}</p>
    </Tag>
  );
}

export const KpiRow = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;

/** Buttons inside the BD Pipeline: squared corners and PACT navy instead of black pills. */
export const BD_BUTTONS = '[&_button.rounded-full]:rounded-md [&_button.bg-black]:!bg-[#1D3461] [&_button.bg-black]:!text-white [&_button.bg-black:hover]:!bg-[#0F2041] [&_button.text-sm]:font-semibold';

export function Panel({ title, subtitle, icon: Icon, children, className, body, collapsible }: {
  title: React.ReactNode; subtitle?: string; collapsible?: boolean; icon?: LucideIcon; children: React.ReactNode; className?: string; body?: string;
}) {
  const [open, setOpen] = useState(true);
  return (
    <Card className={cn('overflow-hidden rounded-xl shadow-sm', className)}>
      <CardHeader className="relative flex-row items-center gap-3 space-y-0 border-b-2 border-teal-500 bg-gradient-to-r from-[#0F2041] via-[#1D3461] to-[#0f5e59] px-4 py-3">
        {Icon && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/20"><Icon className="h-[18px] w-[18px] text-emerald-300" /></span>}
        <div className="min-w-0 flex-1">
          <CardTitle className="text-[15px] font-semibold leading-tight tracking-tight text-white">{title}</CardTitle>
          {subtitle && <p className="mt-0.5 text-xs text-slate-300">{subtitle}</p>}
        </div>
        {collapsible && (
          <>
            <ChevronDown aria-hidden className={cn('h-5 w-5 shrink-0 text-white transition-transform motion-reduce:transition-none', !open && '-rotate-90')} />
            {/* The whole header is the switch */}
            <button type="button" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${typeof title === 'string' ? title : 'section'}`}
              onClick={() => setOpen(!open)} className="absolute inset-0 !mt-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-emerald-300" />
          </>
        )}
      </CardHeader>
      {/* Hidden, not removed, so anything typed inside is kept */}
      <CardContent className={cn('space-y-1 p-4 text-sm', body, !open && 'hidden')}>{children}</CardContent>
    </Card>
  );
}

/** A table or list that fills its card edge to edge. */
export const TableCard = ({ children }: { children: React.ReactNode }) => (
  <Card className="overflow-hidden rounded-xl shadow-sm"><CardContent className="overflow-x-auto p-0">{children}</CardContent></Card>
);

export const Empty = ({ text = 'Nothing here.' }: { text?: string }) => <p className="py-3 text-center text-xs text-muted-foreground">{text}</p>;

/** Filters on the left, actions on the right. */
export function FilterBar({ children, actions, onClear, label, icon: Icon }: {
  children?: React.ReactNode; actions?: React.ReactNode; onClear?: false | (() => void); label?: string; icon?: LucideIcon;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-sm">
      {label && <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">{Icon && <Icon className="h-3.5 w-3.5" />}{label}</span>}
      {children}
      {onClear && <Button type="button" size="sm" variant="ghost" onClick={onClear} className="h-8 gap-1 text-xs"><FilterX className="h-3.5 w-3.5" />Clear filters</Button>}
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Pill({ active, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active: boolean }) {
  return (
    <button type="button" aria-pressed={active} {...props}
      className={cn('inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
        active ? 'bg-teal-700 text-white' : 'bg-muted text-muted-foreground hover:bg-muted/70', className)} />
  );
}

export const Spinner = ({ className }: { className?: string }) => <Loader2 aria-hidden className={cn('h-4 w-4 animate-spin motion-reduce:animate-none', className)} />;

/** A button that spins and cannot be pressed twice while its action is running. */
export function ActionButton({ onClick, disabled, loading, children, ...props }: Omit<ButtonProps, 'onClick'> & { onClick: () => unknown; loading?: boolean }) {
  const [pending, setPending] = useState(false);
  const working = pending || !!loading;
  return (
    <Button type="button" {...props} disabled={disabled || working} aria-busy={working}
      onClick={async () => {
        setPending(true);
        try { await onClick(); } finally { setPending(false); }
      }}>
      {working && <Spinner className="mr-1" />}{children}
    </Button>
  );
}

/** Thin bar at the top of the screen content while data is being fetched again. */
export function LoadingBar({ active }: { active: boolean }) {
  return (
    <div className="h-1 overflow-hidden rounded-full" role={active ? 'progressbar' : undefined} aria-label={active ? 'Loading' : undefined}>
      {active && (
        <>
          <style>{'@keyframes bd-bar{0%{transform:translateX(-100%)}100%{transform:translateX(350%)}}'}</style>
          <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#1D3461] via-teal-500 to-emerald-400 motion-reduce:!animate-none motion-reduce:w-full" style={{ animation: 'bd-bar 1.1s ease-in-out infinite' }} />
        </>
      )}
    </div>
  );
}

export const LineSkeleton = ({ lines = 3 }: { lines?: number }) => (
  <div className="space-y-2" role="status" aria-label="Loading">
    {Array.from({ length: lines }, (_, i) => <Skeleton key={i} className={cn('h-4 rounded-md', i % 2 ? 'w-2/3' : 'w-full')} />)}
  </div>
);

/** Placeholder in the shape of the screen that is loading. */
export function ScreenSkeleton({ shape = 'dashboard' }: { shape?: 'dashboard' | 'table' | 'cards' | 'form' }) {
  const box = (className: string, n: number) => Array.from({ length: n }, (_, i) => <Skeleton key={i} className={className} />);
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      <Skeleton className="h-14" />
      {shape !== 'form' && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{box('h-28', 4)}</div>}
      {shape === 'dashboard' && <div className="grid gap-4 lg:grid-cols-3">{box('h-56', 6)}</div>}
      {shape === 'cards' && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{box('h-44', 6)}</div>}
      {shape === 'table' && <div className="space-y-2 rounded-xl border bg-card p-3">{box('h-8 rounded-md', 8)}</div>}
      {shape === 'form' && box('h-48', 3)}
    </div>
  );
}
