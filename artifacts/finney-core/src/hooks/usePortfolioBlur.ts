import { useEffect, useCallback } from 'react';
import { usePrivacy } from '@/contexts/PrivacyContext';

export function usePortfolioBlur(user: any) {
  const { isMasked, toggleMasking, setMasked } = usePrivacy();

  useEffect(() => {
    if (!user) return;
    const remember = localStorage.getItem(`finney_${user.id}_remember_blur_state`) === 'true';
    if (remember) {
      const saved = localStorage.getItem(`finney_${user.id}_hide_portfolio_values`);
      if (saved !== null) {
        setMasked(saved !== 'false');
      }
    }
  }, [user, setMasked]);

  const toggleBlur = useCallback(() => {
    const nextVal = !isMasked;
    toggleMasking();
    if (!user) return;
    const remember = localStorage.getItem(`finney_${user.id}_remember_blur_state`) === 'true';
    if (remember) {
      localStorage.setItem(`finney_${user.id}_hide_portfolio_values`, String(nextVal));
    } else {
      localStorage.removeItem(`finney_${user.id}_hide_portfolio_values`);
    }
  }, [isMasked, toggleMasking, user]);

  return { isBlurred: isMasked, toggleBlur, setIsBlurred: setMasked };
}
