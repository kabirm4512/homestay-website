import type { ChipTone } from '@/lib/stay/status';

/** A small status chip; tone follows the state (waiting, working, done, stopped). */

const TONES: Record<ChipTone, string> = {
  waiting: 'border-amber-300 bg-amber-50 text-amber-900',
  working: 'border-sky-300 bg-sky-50 text-sky-900',
  done: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  stopped: 'border-gray-300 bg-gray-50 text-gray-700',
};

export default function StatusChip({ tone, label }: { tone: ChipTone; label: string }) {
  return <span className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${TONES[tone]}`}>{label}</span>;
}
