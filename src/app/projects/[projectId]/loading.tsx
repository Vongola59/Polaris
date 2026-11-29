const SkeletonBar = ({ className }: { className?: string }) => (
  <div className={`animate-pulse rounded bg-muted ${className ?? ""}`} />
);

export default function ProjectLoading() {
  return (
    <div className="flex h-full">
      <div className="w-[350px] shrink-0 space-y-2 border-r bg-sidebar p-3">
        <SkeletonBar className="h-4 w-24" />
        {Array.from({ length: 9 }).map((_, index) => (
          <SkeletonBar
            key={index}
            className={index % 3 === 0 ? "ml-4 h-4" : "h-4"}
          />
        ))}
      </div>

      <div className="flex-1 space-y-3 p-6">
        <SkeletonBar className="h-5 w-48" />
        <SkeletonBar className="h-3 w-full" />
        <SkeletonBar className="h-3 w-11/12" />
        <SkeletonBar className="h-3 w-4/5" />
        <SkeletonBar className="h-3 w-2/3" />
      </div>
    </div>
  );
}