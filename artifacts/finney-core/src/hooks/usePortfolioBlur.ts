import { useState, useEffect } from 'react';

export function usePortfolioBlur(user: any) {
  const [isBlurred, setIsBlurred] = useState(true);

  useEffect(() => {
    if (!user) return;
    const remember = localStorage.getItem(`finney_${user.id}_remember_blur_state`) === 'true';
    if (remember) {
      const saved = localStorage.getItem(`finney_${user.id}_hide_portfolio_values`);
      setIsBlurred(saved !== 'false');
    } else {
      setIsBlurred(true);
    }
  }, [user]);

  const toggleBlur = () => {
    setIsBlurred(prev => {
      const nextVal = !prev;
      if (!user) return nextVal;
      const remember = localStorage.getItem(`finney_${user.id}_remember_blur_state`) === 'true';
      if (remember) {
        localStorage.setItem(`finney_${user.id}_hide_portfolio_values`, String(nextVal));
      } else {
        localStorage.removeItem(`finney_${user.id}_hide_portfolio_values`);
      }
      return nextVal;
    });
  };

  return { isBlurred, toggleBlur, setIsBlurred };
}
