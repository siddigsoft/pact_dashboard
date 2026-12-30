import { useEffect, useState } from 'react';
import { db } from './data';

/** The passport-size photo, or the person's initials when there is none. */
export function ExpertPhoto({ name, path, src, className = 'h-10 w-8' }: { name: string; path?: string; src?: string | null; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (path) void db.storage.from('bd-experts').createSignedUrl(path, 3600).then(({ data }: any) => { if (live) setUrl(data?.signedUrl ?? null); });
    return () => { live = false; };
  }, [path]);
  const shown = src ?? url;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return shown
    ? <img src={shown} alt={`Photo of ${name}`} className={`${className} shrink-0 rounded-md border object-cover`} />
    : <span aria-hidden className={`${className} flex shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold text-muted-foreground`}>{initials}</span>;
}
