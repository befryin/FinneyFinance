import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';

const GLOBAL_KEY = 'finney_mobile_hide_toolbar_labels';

export function useMobileNavPreferences() {
  const { user } = useAuth();
  const userKey = user ? `finney_${user.id}_mobile_hide_toolbar_labels` : GLOBAL_KEY;

  const [hideLabels, setHideLabelsState] = useState<boolean>(() => {
    try {
      if (user) {
        const userStored = localStorage.getItem(`finney_${user.id}_mobile_hide_toolbar_labels`);
        if (userStored !== null) return userStored === 'true';
      }
      const globalStored = localStorage.getItem(GLOBAL_KEY);
      return globalStored === 'true';
    } catch {
      return false;
    }
  });

  const setHideLabels = useCallback((val: boolean) => {
    setHideLabelsState(val);
    try {
      localStorage.setItem(GLOBAL_KEY, String(val));
      if (user) {
        localStorage.setItem(`finney_${user.id}_mobile_hide_toolbar_labels`, String(val));
      }
      window.dispatchEvent(new CustomEvent('finney-mobile-toolbar-updated', { detail: { hideLabels: val } }));
    } catch (e) {
      console.warn('Failed to save mobile toolbar preference:', e);
    }
  }, [user]);

  const toggleHideLabels = useCallback(() => {
    setHideLabels(!hideLabels);
  }, [hideLabels, setHideLabels]);

  useEffect(() => {
    const handleCustom = (e: Event) => {
      const customEvent = e as CustomEvent<{ hideLabels: boolean }>;
      if (customEvent.detail && typeof customEvent.detail.hideLabels === 'boolean') {
        setHideLabelsState(customEvent.detail.hideLabels);
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === GLOBAL_KEY || (user && e.key === `finney_${user.id}_mobile_hide_toolbar_labels`)) {
        setHideLabelsState(e.newValue === 'true');
      }
    };

    window.addEventListener('finney-mobile-toolbar-updated', handleCustom);
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('finney-mobile-toolbar-updated', handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, [user]);

  return {
    hideLabels,
    setHideLabels,
    toggleHideLabels,
    iconOnly: hideLabels,
  };
}
