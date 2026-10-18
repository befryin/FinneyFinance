import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

interface PrivacyContextType {
  isMasked: boolean;
  toggleMasking: () => void;
  setMasked: (masked: boolean) => void;
  maskAmount: (val: string | number) => string;
}

const PrivacyContext = createContext<PrivacyContextType | undefined>(undefined);

const STORAGE_KEY = 'finney_privacy_masking';

export function PrivacyProvider({ children }: { children: React.ReactNode }) {
  const [isMasked, setIsMasked] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleMasking = useCallback(() => {
    setIsMasked(prev => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, String(next));
      } catch (e) {
        console.warn('Failed to persist privacy preference:', e);
      }
      return next;
    });
  }, []);

  const setMasked = useCallback((masked: boolean) => {
    setIsMasked(masked);
    try {
      localStorage.setItem(STORAGE_KEY, String(masked));
    } catch (e) {
      console.warn('Failed to persist privacy preference:', e);
    }
  }, []);

  const maskAmount = useCallback((val: string | number): string => {
    if (!isMasked) return String(val);
    const str = String(val);
    const hasCurrency = str.startsWith('$') || str.startsWith('-S') || str.startsWith('-$') || str.startsWith('+S') || str.startsWith('+$');
    return hasCurrency ? '$••••••' : '••••••';
  }, [isMasked]);

  // Global keyboard shortcut: Cmd+Shift+P or Ctrl+Shift+P
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        toggleMasking();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleMasking]);

  return (
    <PrivacyContext.Provider value={{ isMasked, toggleMasking, setMasked, maskAmount }}>
      {children}
    </PrivacyContext.Provider>
  );
}

export function usePrivacy() {
  const context = useContext(PrivacyContext);
  if (!context) {
    throw new Error('usePrivacy must be used within a PrivacyProvider');
  }
  return context;
}

/**
 * Helper component that renders masked bullets when privacy mode is active,
 * or the actual financial value.
 */
export function MaskedValue({
  value,
  className = '',
  allowHoverReveal = true,
}: {
  value: React.ReactNode;
  className?: string;
  allowHoverReveal?: boolean;
}) {
  const { isMasked } = usePrivacy();

  if (!isMasked) {
    return <span className={className}>{value}</span>;
  }

  return (
    <span
      className={`font-mono select-none transition-all duration-200 ${
        allowHoverReveal ? 'hover:filter-none filter blur-[5px] cursor-pointer' : ''
      } ${className}`}
      title={allowHoverReveal ? 'Hover to reveal' : undefined}
    >
      {value}
    </span>
  );
}
