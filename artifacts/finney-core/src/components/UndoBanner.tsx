import React, { useEffect, useState } from 'react';
import { Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface UndoBannerProps {
  label: string;
  onUndo: () => void;
  onDismiss: () => void;
  durationSeconds?: number;
}

export function UndoBanner({
  label,
  onUndo,
  onDismiss,
  durationSeconds = 10,
}: UndoBannerProps) {
  const [timeLeft, setTimeLeft] = useState(durationSeconds);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    setTimeLeft(durationSeconds);
  }, [label, durationSeconds]);

  useEffect(() => {
    if (isPaused) return;
    const interval = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          onDismiss();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isPaused, onDismiss]);

  const percentage = Math.max(0, (timeLeft / durationSeconds) * 100);

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className="fixed bottom-6 right-6 z-50 flex flex-col overflow-hidden rounded-xl border border-border/80 bg-card/95 p-3.5 shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom-5 fade-in duration-300 text-card-foreground min-w-[300px] max-w-[420px]"
      role="alert"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Undo2 className="h-4 w-4" />
          </div>
          <div className="truncate">
            <p className="text-xs font-semibold text-foreground truncate">{label}</p>
            <p className="text-[11px] text-muted-foreground">Undo available ({timeLeft}s)</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            size="sm"
            variant="default"
            onClick={onUndo}
            className="h-7 px-3 text-xs font-medium bg-amber-500 hover:bg-amber-600 text-amber-950 font-semibold"
          >
            Undo
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={onDismiss}
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            title="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full bg-amber-500 transition-all duration-1000 ease-linear rounded-full"
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
