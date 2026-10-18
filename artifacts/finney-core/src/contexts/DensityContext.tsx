import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export type GridDensity = 'standard' | 'compact';

interface DensityContextType {
  density: GridDensity;
  setDensity: (density: GridDensity) => void;
  toggleDensity: () => void;
  isCompact: boolean;
}

const DensityContext = createContext<DensityContextType | undefined>(undefined);

const STORAGE_KEY = 'finney_grid_density';

export function DensityProvider({ children }: { children: React.ReactNode }) {
  const [density, setDensityState] = useState<GridDensity>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('finney_ledger_density') || localStorage.getItem('finney_tx_density');
      return (stored === 'compact' || stored === 'standard') ? stored : 'standard';
    } catch {
      return 'standard';
    }
  });

  const setDensity = useCallback((newDensity: GridDensity) => {
    setDensityState(newDensity);
    try {
      localStorage.setItem(STORAGE_KEY, newDensity);
      localStorage.setItem('finney_ledger_density', newDensity);
      localStorage.setItem('finney_tx_density', newDensity);
    } catch (e) {
      console.warn('Failed to persist density preference:', e);
    }
  }, []);

  const toggleDensity = useCallback(() => {
    setDensity(density === 'compact' ? 'standard' : 'compact');
  }, [density, setDensity]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && (e.newValue === 'compact' || e.newValue === 'standard')) {
        setDensityState(e.newValue);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Global keyboard shortcut: Cmd+Shift+D or Ctrl+Shift+D to toggle row density
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault();
        toggleDensity();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleDensity]);

  return (
    <DensityContext.Provider
      value={{
        density,
        setDensity,
        toggleDensity,
        isCompact: density === 'compact',
      }}
    >
      {children}
    </DensityContext.Provider>
  );
}

export function useDensity() {
  const context = useContext(DensityContext);
  if (!context) {
    throw new Error('useDensity must be used within a DensityProvider');
  }
  return context;
}
