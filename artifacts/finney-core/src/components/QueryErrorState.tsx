import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface QueryErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
}

export default function QueryErrorState({
  title = "Failed to Load Data",
  message = "Could not connect to the Finney API server or an error occurred while loading your financial data.",
  onRetry
}: QueryErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[300px] p-6 text-center bg-card/50 rounded-xl border border-dashed border-border">
      <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-destructive/10 text-destructive mb-4">
        <AlertCircle className="w-6 h-6" />
      </div>
      <h3 className="text-lg font-bold mb-1 text-foreground">{title}</h3>
      <p className="text-sm text-muted-foreground max-w-sm mb-6 leading-relaxed">
        {message}
      </p>
      {onRetry && (
        <Button
          onClick={onRetry}
          variant="outline"
          size="sm"
          className="gap-2 border-border hover:bg-muted"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry Loading
        </Button>
      )}
    </div>
  );
}
