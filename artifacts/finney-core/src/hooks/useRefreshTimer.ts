import { useState, useEffect } from 'react';

function getRelativeTime(date: Date): string {
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const secondsPast = (Date.now() - date.getTime()) / 1000;
  
  if (secondsPast < 60) {
    return 'just now';
  }
  if (secondsPast < 3600) {
    return rtf.format(-Math.floor(secondsPast / 60), 'minute');
  }
  if (secondsPast <= 86400) {
    return rtf.format(-Math.floor(secondsPast / 3600), 'hour');
  }
  return rtf.format(-Math.floor(secondsPast / 86400), 'day');
}

export function useRefreshTimer(initialDate: Date | null = null) {
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(initialDate);
  const [timeAgo, setTimeAgo] = useState<string>('');

  useEffect(() => {
    if (!lastRefreshed) {
      setTimeAgo('');
      return;
    }

    const updateTimer = () => {
      setTimeAgo(getRelativeTime(lastRefreshed));
    };

    updateTimer();
    const interval = setInterval(updateTimer, 60000); // update every minute

    return () => clearInterval(interval);
  }, [lastRefreshed]);

  const updateRefreshTime = () => {
    setLastRefreshed(new Date());
  };

  return { timeAgo, updateRefreshTime };
}
