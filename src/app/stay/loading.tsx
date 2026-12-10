/** Skeleton while a guest app screen loads (no spinners). */
export default function StayLoading() {
  return (
    <div className="space-y-4 p-4" aria-busy="true">
      <div className="h-44 -mx-4 -mt-4 bg-sand-200 animate-pulse" />
      <div className="h-12 rounded-2xl bg-sand-200 animate-pulse" />
      <div className="h-8 w-1/2 rounded-xl bg-sand-200 animate-pulse" />
      <div className="h-40 rounded-3xl bg-sand-200 animate-pulse" />
      <div className="flex gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-20 w-20 rounded-2xl bg-sand-200 animate-pulse" />
        ))}
      </div>
    </div>
  );
}
