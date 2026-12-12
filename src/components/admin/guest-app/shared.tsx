'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { ImagePlus, Loader2, RotateCcw, Save, X } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import { adminRequestJson } from '@/lib/admin-api';
import { compressImageFile } from '@/lib/image-upload';

export type GuestAppSection = 'main' | 'wifi' | 'places' | 'offers';

/**
 * Loads one guest-app settings section, tracks edits, and saves it back (the server sanitises
 * and returns the stored value, which replaces the draft).
 */
export function useGuestAppSection<T>(section: GuestAppSection) {
  const { showToast } = useCRM();
  const [saved, setSaved] = useState<T | null>(null);
  const [draft, setDraft] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch(`/api/stay-admin/settings?section=${section}`, { cache: 'no-store', credentials: 'same-origin' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || (res.status === 403 ? 'Your account cannot open this section.' : 'Could not load these settings.'));
      setSaved(json.value);
      setDraft(json.value);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load these settings.');
    }
  }, [section]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async () => {
    if (!draft) return false;
    setSaving(true);
    const r = await adminRequestJson<{ value: T }>(`/api/stay-admin/settings?section=${section}`, { method: 'PUT', body: { value: draft } });
    setSaving(false);
    if (!r.ok || !r.data) {
      showToast(r.error || 'Could not save.', 'error');
      return false;
    }
    setSaved(r.data.value);
    setDraft(r.data.value);
    showToast('Saved. Guests see the change the next time they open the app.');
    return true;
  }, [draft, section, showToast]);

  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  return { draft, setDraft, saved, error, saving, dirty, save, reset: () => setDraft(saved), reload: load };
}

/** Sticky save / discard bar for a settings section. */
export function SaveBar({ dirty, saving, onSave, onReset }: { dirty: boolean; saving: boolean; onSave: () => void; onReset: () => void }) {
  return (
    <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-sand-200 bg-white/95 p-3 shadow-lg backdrop-blur">
      <span className="mr-auto text-xs font-semibold text-forest-600">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
      <button type="button" disabled={!dirty || saving} onClick={onReset} className="flex min-h-[40px] items-center gap-1 rounded-xl border border-sand-300 px-3 text-xs font-bold disabled:opacity-40">
        <RotateCcw className="h-4 w-4" /> Discard
      </button>
      <button type="button" disabled={!dirty || saving} onClick={onSave} className="flex min-h-[40px] items-center gap-1 rounded-xl bg-forest-900 px-4 text-xs font-bold text-white disabled:opacity-40">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
      </button>
    </div>
  );
}

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-xs font-bold text-forest-900">
        {label}
      </label>
      {children}
      {hint && <p className="text-[11px] text-forest-600">{hint}</p>}
    </div>
  );
}

export const inputCls = 'w-full min-h-[40px] rounded-xl border border-sand-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-forest-800/30';
export const textareaCls = 'w-full rounded-xl border border-sand-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-forest-800/30';

/**
 * Photos for a guest-app item: uploads to the property's own public photo storage
 * (compressed in the browser first) and keeps only the URLs. No web images.
 */
export function ImageListField({ label, hint, value, onChange, max = 6 }: { label: string; hint?: string; value: string[]; onChange: (next: string[]) => void; max?: number }) {
  const { showToast } = useCRM();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(value);
  latest.current = value;

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    for (const file of Array.from(files).slice(0, Math.max(0, max - latest.current.length))) {
      try {
        const dataUrl = await compressImageFile(file);
        const r = await adminRequestJson<{ file: { url: string } }>('/api/uploads', { method: 'POST', body: { kind: 'cms_image', dataUrl } });
        if (!r.ok || !r.data?.file?.url) throw new Error(r.error || 'The photo could not be uploaded.');
        latest.current = [...latest.current, r.data.file.url];
        onChange(latest.current);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not read this photo.', 'error');
      }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
  };

  return (
    <div className="space-y-1">
      <p className="text-xs font-bold text-forest-900">{label}</p>
      <div className="flex flex-wrap gap-2">
        {value.map((src, i) => (
          <div key={src} className="relative h-20 w-24 overflow-hidden rounded-xl border border-sand-200 bg-sand-100">
            <Image src={src} alt="" fill sizes="96px" className="object-cover" />
            <button
              type="button"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              aria-label="Remove photo"
              className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-rose-700 shadow"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        {value.length < max && (
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="flex h-20 w-24 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-sand-300 text-[11px] font-bold text-forest-700 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
            {busy ? 'Uploading' : 'Add photo'}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
      {hint && <p className="text-[11px] text-forest-600">{hint}</p>}
    </div>
  );
}

/** Number input that keeps an empty field as null (e.g. coordinates not set yet). */
export function NullableNumber({ id, value, onChange, step = 'any', placeholder }: { id?: string; value: number | null; onChange: (v: number | null) => void; step?: string; placeholder?: string }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => {
    setText((t) => (t.trim() === '' && value === null ? t : Number(t) === value ? t : value === null ? '' : String(value)));
  }, [value]);
  return (
    <input
      id={id}
      inputMode="decimal"
      step={step}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        onChange(e.target.value.trim() === '' || !Number.isFinite(n) ? null : n);
      }}
      className={inputCls}
    />
  );
}

/** "18:00, 19:30" ⇄ ['18:00', '19:30'] (kept as typed until it parses). */
export function SlotsField({ id, value, onChange }: { id: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => setText((t) => (t.split(/[,\s]+/).filter(Boolean).join(',') === value.join(',') ? t : value.join(', '))), [value]);
  return (
    <input
      id={id}
      className={inputCls}
      value={text}
      placeholder="18:00, 19:00, 20:00"
      onChange={(e) => {
        setText(e.target.value);
        const slots = e.target.value
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter((s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s));
        onChange(Array.from(new Set(slots)).sort());
      }}
    />
  );
}
