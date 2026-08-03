import { useState, useEffect } from 'react';

export function useIsActiveTab(): boolean {
  const [isActive, setIsActive] = useState(true);
  useEffect(() => {
    const handler = () => setIsActive(!document.hidden);
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, []);
  return isActive;
}