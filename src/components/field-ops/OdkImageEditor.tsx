// Rotate, crop and enhance an attachment on screen. The original in ODK is never changed.
import { useEffect, useRef, useState } from 'react';
import { Check, Crop, Download, RotateCcw, RotateCw, Sparkles, Undo2, UserSquare, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { enhancePixels, selectionFor, type Box } from './odkImageEdit';

const MAX_SIDE = 2400;

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function OdkImageEditor({ src, alt, fileName, zoom = 1 }: { src: string; alt: string; fileName: string; zoom?: number }) {
  const view = useRef<HTMLCanvasElement>(null);
  const original = useRef<HTMLCanvasElement | null>(null);
  const [work, setWork] = useState<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [enhance, setEnhance] = useState(false);
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [cropping, setCropping] = useState<'free' | 'passport' | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let live = true;
    const image = new Image();
    image.onload = () => {
      if (!live) return;
      const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = canvasOf(image.naturalWidth * scale, image.naturalHeight * scale);
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
      original.current = canvas;
      setWork(canvas);
    };
    image.onerror = () => { if (live) setFailed(true); };
    image.src = src;
    return () => { live = false; };
  }, [src]);

  useEffect(() => {
    const canvas = view.current;
    if (!canvas || !work) return;
    canvas.width = work.width;
    canvas.height = work.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(work, 0, 0);
    if (enhance || brightness || contrast) {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      enhancePixels(pixels.data, canvas.width, canvas.height, { enhance, brightness, contrast });
      ctx.putImageData(pixels, 0, 0);
    }
  }, [work, enhance, brightness, contrast]);

  const stopCrop = () => { setCropping(null); setBox(null); };

  const rotate = (turn: 1 | -1) => {
    if (!work) return;
    const next = canvasOf(work.height, work.width);
    const ctx = next.getContext('2d')!;
    ctx.translate(next.width / 2, next.height / 2);
    ctx.rotate((turn * Math.PI) / 2);
    ctx.drawImage(work, -work.width / 2, -work.height / 2);
    stopCrop();
    setWork(next);
  };

  const applyCrop = () => {
    if (!work || !box) return;
    const next = canvasOf(box.w * work.width, box.h * work.height);
    next.getContext('2d')!.drawImage(work, box.x * work.width, box.y * work.height, next.width, next.height, 0, 0, next.width, next.height);
    stopCrop();
    setWork(next);
  };

  const reset = () => { stopCrop(); setEnhance(false); setBrightness(0); setContrast(0); setWork(original.current); };

  const point = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  const download = () => view.current?.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fileName.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|]+/g, ' ')} (edited).jpg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/jpeg', 0.95);

  if (failed) return <p className="text-xs text-slate-300">This picture can't be shown here. Download it to check.</p>;

  const tool = 'h-7 gap-1 px-2 text-[11px]';
  return (
    <div className="flex w-full min-w-0 flex-col items-center gap-2">
      <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-lg bg-white p-1.5 text-slate-700">
        <Button type="button" size="sm" variant="outline" className={tool} disabled={!work} onClick={() => rotate(-1)} title="Rotate left"><RotateCcw className="h-3.5 w-3.5" />Left</Button>
        <Button type="button" size="sm" variant="outline" className={tool} disabled={!work} onClick={() => rotate(1)} title="Rotate right"><RotateCw className="h-3.5 w-3.5" />Right</Button>
        {cropping ? (
          <>
            <Button type="button" size="sm" className={tool} disabled={!box} onClick={applyCrop}><Check className="h-3.5 w-3.5" />Apply crop</Button>
            <Button type="button" size="sm" variant="outline" className={tool} onClick={stopCrop}><X className="h-3.5 w-3.5" />Cancel</Button>
          </>
        ) : (
          <>
            <Button type="button" size="sm" variant="outline" className={tool} disabled={!work} onClick={() => setCropping('free')}><Crop className="h-3.5 w-3.5" />Crop</Button>
            <Button type="button" size="sm" variant="outline" className={tool} disabled={!work} onClick={() => setCropping('passport')}><UserSquare className="h-3.5 w-3.5" />Passport crop</Button>
          </>
        )}
        <Button type="button" size="sm" variant={enhance ? 'default' : 'outline'} className={tool} aria-pressed={enhance} disabled={!work} onClick={() => setEnhance(v => !v)}><Sparkles className="h-3.5 w-3.5" />Enhance</Button>
        {([['Light', brightness, setBrightness], ['Contrast', contrast, setContrast]] as const).map(([label, value, set]) => (
          <label key={label} className="flex items-center gap-1 text-[11px]">
            {label}
            <input type="range" min={-50} max={50} value={value} className="w-20" onChange={e => set(Number(e.target.value))} onKeyDown={e => e.stopPropagation()} />
          </label>
        ))}
        <Button type="button" size="sm" variant="outline" className={tool} disabled={!work} onClick={reset}><Undo2 className="h-3.5 w-3.5" />Reset</Button>
        <Button type="button" size="sm" className={tool} disabled={!work || !!cropping} onClick={download}><Download className="h-3.5 w-3.5" />Save copy</Button>
      </div>
      {cropping && <p className="text-[11px] text-slate-300">Drag over the picture to choose the area{cropping === 'passport' ? ' (kept at passport shape, 35 × 45)' : ''}.</p>}
      <div
        className={`relative inline-block max-w-full select-none ${cropping ? 'cursor-crosshair touch-none' : ''}`}
        style={{ transform: cropping ? undefined : `scale(${zoom})` }}
        onPointerDown={e => { if (!cropping) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); start.current = point(e); setBox(null); }}
        onPointerMove={e => { if (start.current && work) setBox(selectionFor(start.current, point(e), work.width, work.height, cropping === 'passport' ? 35 / 45 : null)); }}
        onPointerUp={() => { start.current = null; }}
        onPointerCancel={() => { start.current = null; }}
      >
        <canvas ref={view} role="img" aria-label={alt} className="block max-h-[46vh] max-w-full rounded shadow-xl" />
        {box && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}
