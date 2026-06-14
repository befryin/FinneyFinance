import { useState, useEffect } from 'react';
import { numberPreferences } from '@/lib/numberPreferences';

export function useShowFullNumbers() {
  const [showFull, setShowFull] = useState(numberPreferences.getShowFullNumbers());

  useEffect(() => {
    return numberPreferences.subscribe((val) => {
      setShowFull(val);
    });
  }, []);

  return [showFull, numberPreferences.setShowFullNumbers] as const;
}
