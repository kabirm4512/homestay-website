'use client';

import { useMemo, useRef, useState } from 'react';
import { Camera, Check, ChevronLeft, ChevronRight, FileText, Loader2, Lock, UserRound } from 'lucide-react';
import { useErrorText, useT } from './I18n';
import RichText from './RichText';
import StatusChip from './StatusChip';
import { useCRM } from '@/context/CRMContext';
import { stayApi } from '@/lib/stay/api';
import { readDocumentFile } from '@/lib/image-upload';
import { DOC_TYPES, DocSide, FIELD_STEP, MissingField, RegistrationData, VISA_TYPES } from '@/lib/stay/registration';
import type { ChipTone } from '@/lib/stay/status';

export interface CardView {
  slot: number;
  isChild: boolean;
  index: number;
  status: 'not_started' | 'draft' | 'submitted' | 'verified';
  data: RegistrationData;
  files: { front: boolean; back: boolean; visa: boolean };
  missing: MissingField[];
  submittedAt: string | null;
}
type Progress = { registered: number; required: number };

const TONE: Record<CardView['status'], ChipTone> = { not_started: 'stopped', draft: 'waiting', submitted: 'done', verified: 'done' };
const inputCls = 'w-full min-h-[48px] rounded-xl border border-sand-300 bg-white px-3 text-[16px] text-forest-950 focus:outline-none focus:ring-2 focus:ring-forest-800/30';

/**
 * Online check-in: a card per guest (adults required, children optional), each in three
 * steps (document, details, review and consent). Drafts save on every step; photos upload
 * as soon as they are picked (compressed in the browser, stored privately).
 */
export default function CheckInFlow({
  initialCards,
  initialProgress,
  consentText,
  propertyName,
  prefill,
}: {
  initialCards: CardView[];
  initialProgress: Progress;
  consentText: string;
  propertyName: string;
  prefill: { fullName: string; phone: string; email: string };
}) {
  const t = useT();
  const [cards, setCards] = useState(initialCards);
  const [progress, setProgress] = useState(initialProgress);
  const [openSlot, setOpenSlot] = useState<number | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const label = (c: CardView) => (c.isChild ? t('checkin.childN', { n: c.index }) : c.slot === 1 ? t('checkin.guestLead') : t('checkin.guestN', { n: c.index }));
  const setCard = (card: CardView) => setCards((list) => list.map((c) => (c.slot === card.slot ? card : c)));
  const open = (slot: number | null) => {
    setOpenSlot(slot);
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'start' }));
  };
  const current = cards.find((c) => c.slot === openSlot) || null;
  const done = progress.registered >= progress.required;

  return (
    <div ref={top} className="scroll-mt-16 space-y-4">
      {current ? (
        <GuestForm
          key={current.slot}
          card={current}
          title={label(current)}
          consentText={consentText}
          propertyName={propertyName}
          prefill={current.slot === 1 ? prefill : null}
          onChange={setCard}
          onBack={() => open(null)}
          onSubmitted={(card, p) => {
            setCard(card);
            setProgress(p);
            open(null);
          }}
        />
      ) : (
        <>
          <div>
            <h1 className="font-serif text-2xl font-bold text-forest-950">{t('checkin.title')}</h1>
            <p className="mt-1 text-sm text-forest-700">{t('checkin.intro')}</p>
          </div>
          <div className="space-y-2 rounded-2xl border border-sand-200 bg-white p-4">
            <p className="text-sm font-bold text-forest-950">{t('checkin.progress', { done: progress.registered, total: progress.required })}</p>
            <div className="h-2 overflow-hidden rounded-full bg-sand-100" role="progressbar" aria-valuemin={0} aria-valuemax={progress.required} aria-valuenow={progress.registered}>
              <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${Math.round((progress.registered / Math.max(1, progress.required)) * 100)}%` }} />
            </div>
            {done && <p className="text-sm text-emerald-800">{t('checkin.allDone')}</p>}
          </div>
          <ul className="space-y-2">
            {cards.map((c) => (
              <li key={c.slot}>
                <button type="button" onClick={() => open(c.slot)} className="flex w-full min-h-[64px] items-center gap-3 rounded-2xl border border-sand-200 bg-white px-4 py-3 text-left">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${c.status === 'submitted' || c.status === 'verified' ? 'bg-emerald-100 text-emerald-800' : 'bg-sand-100 text-forest-700'}`} aria-hidden>
                    {c.status === 'submitted' || c.status === 'verified' ? <Check className="h-5 w-5" /> : <UserRound className="h-5 w-5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-bold text-forest-950">{label(c)}</span>
                    {c.data.fullName && <span className="block truncate text-sm text-forest-700">{c.data.fullName}</span>}
                  </span>
                  <StatusChip tone={TONE[c.status]} label={t(`checkin.status.${c.status}`)} />
                  <ChevronRight className="h-4 w-4 shrink-0 text-forest-500" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function GuestForm({
  card,
  title,
  consentText,
  propertyName,
  prefill,
  onChange,
  onBack,
  onSubmitted,
}: {
  card: CardView;
  title: string;
  consentText: string;
  propertyName: string;
  prefill: { fullName: string; phone: string; email: string } | null;
  onChange: (c: CardView) => void;
  onBack: () => void;
  onSubmitted: (c: CardView, p: Progress) => void;
}) {
  const t = useT();
  const errorText = useErrorText();
  const { showToast } = useCRM();
  const locked = card.status === 'submitted' || card.status === 'verified';
  const [data, setData] = useState<RegistrationData>(() => {
    const d = { ...card.data };
    if (prefill && card.status === 'not_started') {
      d.fullName = d.fullName || prefill.fullName;
      d.phone = d.phone || prefill.phone;
      d.email = d.email || prefill.email;
    }
    return d;
  });
  const [step, setStep] = useState<1 | 2 | 3>(() => (locked ? 3 : card.status === 'draft' && !card.missing.some((m) => FIELD_STEP[m] === 1) ? 2 : 1));
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<DocSide | null>(null);
  const [previews, setPreviews] = useState<Partial<Record<DocSide, string>>>({});
  const [agree, setAgree] = useState(false);

  const set = <K extends keyof RegistrationData>(k: K, v: RegistrationData[K]) => setData((d) => ({ ...d, [k]: v }));
  const sides: { side: DocSide; key: string }[] = data.foreign
    ? [
        { side: 'front', key: 'checkin.side.passport' },
        { side: 'visa', key: 'checkin.side.visa' },
      ]
    : [
        { side: 'front', key: 'checkin.side.front' },
        { side: 'back', key: data.docType === 'passport' || card.isChild ? 'checkin.side.backOptional' : 'checkin.side.back' },
      ];
  const fieldLabel = (m: MissingField) =>
    ({
      country: t('checkin.country'),
      docType: t('checkin.docType'),
      front: data.foreign ? t('checkin.side.passport') : t('checkin.side.front'),
      back: t('checkin.side.back'),
      visa: t('checkin.side.visa'),
      fullName: t('checkin.fullName'),
      phone: t('checkin.phone'),
      address: t('checkin.address'),
      city: t('checkin.city'),
      docNumber: t('checkin.passportNumber'),
      visaNumber: t('checkin.visaNumber'),
      visaType: t('checkin.visaType'),
      visaExpiry: t('checkin.visaExpiry'),
      arrivalDate: t('checkin.arrivalDate'),
      arrivedFrom: t('checkin.arrivedFrom'),
      nextDestination: t('checkin.nextDestination'),
    })[m];

  const save = async (): Promise<CardView | null> => {
    if (locked) return card;
    setBusy(true);
    const { consentAt: _c, ...patch } = data;
    void _c;
    const r = await stayApi<{ card: CardView }>('/api/stay/registrations', { method: 'PUT', body: { slot: card.slot, data: patch } });
    setBusy(false);
    if (!r.ok || !r.json.card) {
      showToast(errorText(r.json?.code, r.status), 'error');
      return null;
    }
    onChange(r.json.card);
    setData((d) => ({ ...d, docNumber: r.json.card.data.docNumber, visaNumber: r.json.card.data.visaNumber, country: r.json.card.data.country, docType: r.json.card.data.docType }));
    return r.json.card;
  };
  const go = async (next: 1 | 2 | 3) => {
    if (next > step && !(await save())) return;
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  const upload = async (side: DocSide, file: File | undefined) => {
    if (!file) return;
    setUploading(side);
    try {
      // Nationality and document type first, so the server knows which photos apply.
      if (!(await save())) return;
      const dataUrl = await readDocumentFile(file);
      const r = await stayApi<{ card: CardView }>('/api/stay/registrations/document', { method: 'POST', body: { slot: card.slot, side, dataUrl } });
      if (!r.ok || !r.json.card) {
        showToast(errorText(r.json?.code, r.status), 'error');
        return;
      }
      setPreviews((p) => ({ ...p, [side]: dataUrl }));
      onChange(r.json.card);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('errors.generic'), 'error');
    } finally {
      setUploading(null);
    }
  };

  const submit = async () => {
    setBusy(true);
    const r = await stayApi<{ card: CardView; progress: Progress }>('/api/stay/registrations', { method: 'POST', body: { slot: card.slot, consent: true } });
    setBusy(false);
    if (!r.ok || !r.json.card) {
      showToast(errorText(r.json?.code, r.status), 'error');
      return;
    }
    showToast(t('checkin.submitted'));
    onSubmitted(r.json.card, r.json.progress);
  };

  const missing = useMemo(() => card.missing, [card.missing]);
  const stepNames = [t('checkin.step.1'), t('checkin.step.2'), t('checkin.step.3')];

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="-ml-2 inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold text-forest-700">
        <ChevronLeft className="h-4 w-4" aria-hidden /> {t('checkin.allGuests')}
      </button>
      <div>
        <h1 className="font-serif text-2xl font-bold text-forest-950">{title}</h1>
        {!locked && <p className="text-sm text-forest-600">{t('checkin.stepOf', { n: step })}</p>}
      </div>
      {!locked && (
        <ol className="grid grid-cols-3 gap-1.5" aria-label={t('checkin.title')}>
          {stepNames.map((name, i) => (
            <li key={name}>
              <button
                type="button"
                onClick={() => void go((i + 1) as 1 | 2 | 3)}
                aria-current={step === i + 1 ? 'step' : undefined}
                className={`w-full min-h-[44px] rounded-xl border px-1 text-[13px] font-bold ${step === i + 1 ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 bg-white text-forest-800'}`}
              >
                {i + 1}. {name}
              </button>
            </li>
          ))}
        </ol>
      )}

      {step === 1 && !locked && (
        <div className="space-y-5">
          {card.isChild && <p className="rounded-xl bg-sand-100 p-3 text-sm text-forest-800">{data.foreign ? t('checkin.foreignChildNote') : t('checkin.childNote')}</p>}
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold text-forest-900">{t('checkin.nationality')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {[false, true].map((foreign) => (
                <button
                  key={String(foreign)}
                  type="button"
                  aria-pressed={data.foreign === foreign}
                  onClick={() => setData((d) => ({ ...d, foreign, country: foreign ? (/^india$/i.test(d.country) ? '' : d.country) : 'India', docType: foreign ? 'passport' : d.docType === 'passport' && d.foreign ? '' : d.docType }))}
                  className={`min-h-[48px] rounded-xl border text-sm font-bold ${data.foreign === foreign ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 bg-white text-forest-900'}`}
                >
                  {foreign ? t('checkin.foreign') : t('checkin.indian')}
                </button>
              ))}
            </div>
          </fieldset>
          {data.foreign ? (
            <>
              <TextField id="ci-country" label={t('checkin.country')} value={data.country} onChange={(v) => set('country', v)} autoComplete="country-name" />
              <p className="text-sm text-forest-700">{t('checkin.foreignPassport')}</p>
            </>
          ) : (
            <fieldset className="space-y-2">
              <legend className="text-sm font-bold text-forest-900">{t('checkin.docType')}</legend>
              <div className="grid grid-cols-2 gap-2">
                {DOC_TYPES.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={data.docType === d}
                    onClick={() => set('docType', d)}
                    className={`min-h-[48px] rounded-xl border px-2 text-sm font-bold ${data.docType === d ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 bg-white text-forest-900'}`}
                  >
                    {t(`checkin.doc.${d}`)}
                  </button>
                ))}
              </div>
              {data.docType === 'aadhaar' && <p className="text-xs text-forest-700">{t('checkin.aadhaarHint')}</p>}
            </fieldset>
          )}
          <div className="space-y-2">
            <p className="text-sm font-bold text-forest-900">{t('checkin.photos')}</p>
            <p className="text-xs text-forest-600">{t('checkin.photoHint')}</p>
            <div className="grid grid-cols-2 gap-2">
              {sides.map(({ side, key }) => (
                <PhotoTile
                  key={side}
                  label={t(key)}
                  has={card.files[side]}
                  preview={previews[side]}
                  busy={uploading === side}
                  disabled={Boolean(uploading) || busy || (!data.foreign && !data.docType && !card.isChild)}
                  onFile={(f) => void upload(side, f)}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {step === 2 && !locked && (
        <div className="space-y-4">
          <TextField id="ci-name" label={t('checkin.fullName')} value={data.fullName} onChange={(v) => set('fullName', v)} autoComplete="name" />
          <TextField id="ci-phone" label={t('checkin.phone')} type="tel" value={data.phone} onChange={(v) => set('phone', v)} autoComplete="tel" inputMode="tel" />
          <TextField id="ci-email" label={t('checkin.email')} type="email" value={data.email} onChange={(v) => set('email', v)} autoComplete="email" inputMode="email" />
          <TextArea id="ci-address" label={t('checkin.address')} value={data.address} onChange={(v) => set('address', v)} autoComplete="street-address" />
          <TextField id="ci-city" label={t('checkin.city')} value={data.city} onChange={(v) => set('city', v)} autoComplete="address-level2" />
          {data.foreign && (
            <fieldset className="space-y-4 rounded-2xl border border-sand-200 bg-white p-3">
              <legend className="px-1 text-sm font-bold text-forest-900">{t('checkin.formC')}</legend>
              <p className="text-xs text-forest-600">{t('checkin.formCNote')}</p>
              <TextField id="ci-passport" label={t('checkin.passportNumber')} value={data.docNumber} onChange={(v) => set('docNumber', v)} autoComplete="off" />
              <TextField id="ci-visa" label={t('checkin.visaNumber')} value={data.visaNumber} onChange={(v) => set('visaNumber', v)} autoComplete="off" />
              <div className="space-y-1">
                <label htmlFor="ci-visatype" className="block text-sm font-bold text-forest-900">
                  {t('checkin.visaType')}
                </label>
                <select id="ci-visatype" value={data.visaType} onChange={(e) => set('visaType', e.target.value as RegistrationData['visaType'])} className={inputCls}>
                  <option value="">{t('checkin.choose')}</option>
                  {VISA_TYPES.map((v) => (
                    <option key={v} value={v}>
                      {t(`checkin.visa.${v}`)}
                    </option>
                  ))}
                </select>
              </div>
              <TextField id="ci-visaexp" label={t('checkin.visaExpiry')} type="date" value={data.visaExpiry} onChange={(v) => set('visaExpiry', v)} />
              <TextField id="ci-arrival" label={t('checkin.arrivalDate')} type="date" value={data.arrivalDate} onChange={(v) => set('arrivalDate', v)} />
              <TextField id="ci-from" label={t('checkin.arrivedFrom')} value={data.arrivedFrom} onChange={(v) => set('arrivedFrom', v)} />
              <TextField id="ci-next" label={t('checkin.nextDestination')} value={data.nextDestination} onChange={(v) => set('nextDestination', v)} />
            </fieldset>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          {locked && (
            <p className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {t('checkin.locked')}
            </p>
          )}
          <dl className="divide-y divide-sand-100 rounded-2xl border border-sand-200 bg-white text-sm">
            {[
              [t('checkin.fullName'), card.data.fullName],
              [t('checkin.nationality'), card.data.foreign ? card.data.country : t('checkin.indian')],
              [t('checkin.docType'), card.data.docType ? t(`checkin.doc.${card.data.docType}`) : ''],
              [
                t('checkin.documentsLabel'),
                sides
                  .filter(({ side }) => card.files[side])
                  .map(({ key }) => t(key))
                  .join(', '),
              ],
              [t('checkin.phone'), card.data.phone],
              [t('checkin.email'), card.data.email],
              [t('checkin.address'), [card.data.address, card.data.city].filter(Boolean).join(', ')],
              ...(card.data.foreign
                ? [
                    [t('checkin.passportNumber'), card.data.docNumber],
                    [t('checkin.visaNumber'), card.data.visaNumber],
                    [t('checkin.visaType'), card.data.visaType ? t(`checkin.visa.${card.data.visaType}`) : ''],
                    [t('checkin.visaExpiry'), card.data.visaExpiry],
                    [t('checkin.arrivalDate'), card.data.arrivalDate],
                    [t('checkin.arrivedFrom'), card.data.arrivedFrom],
                    [t('checkin.nextDestination'), card.data.nextDestination],
                  ]
                : []),
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 px-3 py-2.5">
                <dt className="shrink-0 text-forest-600">{k}</dt>
                <dd className="min-w-0 break-words text-right font-semibold text-forest-950">{v || <span className="font-normal text-forest-400">{t('checkin.notProvided')}</span>}</dd>
              </div>
            ))}
          </dl>
          {!locked && (
            <>
              {missing.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <p>{t('checkin.missing', { fields: missing.map(fieldLabel).join(', ') })}</p>
                  <button type="button" onClick={() => setStep(FIELD_STEP[missing[0]])} className="min-h-[40px] font-bold underline">
                    {t(`checkin.step.${FIELD_STEP[missing[0]]}`)} →
                  </button>
                </div>
              )}
              <section className="space-y-2 rounded-2xl border border-sand-200 bg-white p-3" aria-labelledby="ci-consent">
                <h2 id="ci-consent" className="text-sm font-bold text-forest-950">
                  {t('checkin.consentTitle')}
                </h2>
                <RichText text={consentText || t('checkin.consentDefault')} className="text-sm leading-relaxed text-forest-800" />
                <label className="flex min-h-[48px] items-start gap-3 pt-1 text-sm font-semibold text-forest-950">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 h-5 w-5 shrink-0" />
                  {t('checkin.consentAgree', { property: propertyName })}
                </label>
              </section>
              <button
                type="button"
                disabled={busy || !agree || missing.length > 0}
                onClick={() => void submit()}
                className="w-full min-h-[52px] rounded-2xl bg-forest-900 text-[15px] font-bold text-white disabled:opacity-50"
              >
                {busy ? t('checkin.submitting') : t('checkin.submit')}
              </button>
            </>
          )}
        </div>
      )}

      {!locked && step < 3 && (
        <div className="flex gap-2 pt-2">
          {step > 1 && (
            <button type="button" disabled={busy} onClick={() => void go((step - 1) as 1 | 2)} className="min-h-[52px] flex-1 rounded-2xl border border-forest-900 text-[15px] font-bold text-forest-900">
              {t('checkin.previous')}
            </button>
          )}
          <button type="button" disabled={busy || Boolean(uploading)} onClick={() => void go((step + 1) as 2 | 3)} className="min-h-[52px] flex-[2] rounded-2xl bg-forest-900 text-[15px] font-bold text-white disabled:opacity-50">
            {busy ? t('checkin.saving') : t('checkin.next')}
          </button>
        </div>
      )}
    </div>
  );
}

function PhotoTile({ label, has, preview, busy, disabled, onFile }: { label: string; has: boolean; preview?: string; busy: boolean; disabled: boolean; onFile: (f: File | undefined) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const isPdf = preview?.startsWith('data:application/pdf');
  return (
    <div className="space-y-1">
      <button
        type="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
        className={`relative flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border-2 text-xs font-bold disabled:opacity-50 ${has ? 'border-emerald-400 bg-emerald-50 text-emerald-900' : 'border-dashed border-sand-300 bg-white text-forest-800'}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {preview && !isPdf && <img src={preview} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />}
        <span className={`relative flex flex-col items-center gap-1 px-2 text-center ${preview && !isPdf ? 'rounded-xl bg-white/90 py-1.5 shadow-sm' : ''}`}>
          {busy ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> : isPdf ? <FileText className="h-6 w-6" aria-hidden /> : has ? <Check className="h-6 w-6" aria-hidden /> : <Camera className="h-6 w-6" aria-hidden />}
          <span>{label}</span>
          <span className="font-semibold">{busy ? t('checkin.uploading') : has ? (isPdf ? t('checkin.pdfAdded') : t('checkin.added')) : t('checkin.addPhoto')}</span>
        </span>
      </button>
      {has && !busy && (
        <button type="button" disabled={disabled} onClick={() => input.current?.click()} className="min-h-[36px] w-full text-xs font-bold text-forest-700 underline">
          {t('checkin.replace')}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          onFile(f);
        }}
      />
    </div>
  );
}

function TextField({
  id,
  label,
  value,
  onChange,
  type = 'text',
  autoComplete,
  inputMode,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-bold text-forest-900">
        {label}
      </label>
      <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} inputMode={inputMode} className={inputCls} />
    </div>
  );
}

function TextArea({ id, label, value, onChange, autoComplete }: { id: string; label: string; value: string; onChange: (v: string) => void; autoComplete?: string }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-bold text-forest-900">
        {label}
      </label>
      <textarea id={id} rows={2} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} className={`${inputCls} py-2`} />
    </div>
  );
}
