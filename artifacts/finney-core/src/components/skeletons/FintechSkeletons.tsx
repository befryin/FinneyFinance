import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export function MetricCardSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4", className)}>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-6 w-6 rounded-full" />
          </div>
          <Skeleton className="h-8 w-36 rounded" />
          <div className="flex items-center gap-2 pt-1">
            <Skeleton className="h-4 w-16 rounded-full" />
            <Skeleton className="h-3 w-20 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({
  rows = 8,
  columns = 6,
  className,
}: {
  rows?: number;
  columns?: number;
  className?: string;
}) {
  return (
    <div className={cn("rounded-lg border border-border/80 bg-card overflow-hidden shadow-xs", className)}>
      {/* Header bar skeleton */}
      <div className="p-3 border-b border-border/60 flex items-center justify-between gap-4">
        <Skeleton className="h-8 w-48 rounded-md" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-24 rounded-md" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border/60 bg-muted/30">
              <th className="p-3 w-8">
                <Skeleton className="h-4 w-4 rounded" />
              </th>
              {Array.from({ length: columns - 1 }).map((_, i) => (
                <th key={i} className="p-3 text-left">
                  <Skeleton className="h-4 w-20 rounded" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/40">
            {Array.from({ length: rows }).map((_, rowIndex) => (
              <tr key={rowIndex} className="hover:bg-muted/10 transition-colors">
                <td className="p-3 w-8">
                  <Skeleton className="h-4 w-4 rounded" />
                </td>
                {Array.from({ length: columns - 1 }).map((_, colIndex) => (
                  <td key={colIndex} className="p-3">
                    <Skeleton
                      className={cn(
                        "h-4 rounded",
                        colIndex === 0
                          ? "w-24"
                          : colIndex === 1
                          ? "w-36"
                          : colIndex === columns - 2
                          ? "w-20 ml-auto"
                          : "w-16"
                      )}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ChartSkeleton({ className, height }: { className?: string; height?: string }) {
  return (
    <div className={cn("rounded-xl border border-border/80 bg-card p-5 space-y-4 shadow-xs", className)}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-28 rounded" />
          <Skeleton className="h-8 w-44 rounded" />
        </div>
        <div className="flex items-center gap-1.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-10 rounded-md" />
          ))}
        </div>
      </div>

      <div className={cn("w-full flex items-end gap-2 pt-8 pb-2", height || "h-64 sm:h-72")}>
        {Array.from({ length: 24 }).map((_, i) => {
          // Dynamic varying heights for realistic pulsing chart
          const heights = ['h-1/4', 'h-1/3', 'h-1/2', 'h-2/3', 'h-3/4', 'h-4/5', 'h-3/5', 'h-2/5'];
          const h = heights[i % heights.length];
          return (
            <div key={i} className="flex-1 flex items-end h-full">
              <Skeleton className={cn("w-full rounded-xs", h)} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
