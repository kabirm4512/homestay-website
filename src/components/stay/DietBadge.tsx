/** Diet mark used on the menu: the familiar square-with-dot, plus a leaf for vegan. */
export default function DietBadge({ diet, label }: { diet: 'veg' | 'non_veg' | 'egg' | 'vegan'; label: string }) {
  const color = diet === 'non_veg' ? 'border-rose-700 bg-rose-700' : diet === 'egg' ? 'border-amber-500 bg-amber-500' : 'border-emerald-700 bg-emerald-700';
  return (
    <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-2 ${color.split(' ')[0]}`} title={label} aria-label={label} role="img">
      {diet === 'vegan' ? (
        <svg viewBox="0 0 10 10" className="h-2.5 w-2.5 fill-emerald-700" aria-hidden>
          <path d="M9 1C4 1 1 3.5 1 7.5c0 .6.1 1 .2 1.5C2 6 4.5 4 7 3.5 5 4.5 3 6.5 2 9c4 .5 7-2.5 7-8z" />
        </svg>
      ) : diet === 'non_veg' ? (
        <span className="h-0 w-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-rose-700" aria-hidden />
      ) : (
        <span className={`h-2 w-2 rounded-full ${color.split(' ')[1]}`} aria-hidden />
      )}
    </span>
  );
}
