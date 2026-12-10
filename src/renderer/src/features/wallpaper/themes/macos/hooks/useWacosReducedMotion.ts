import { useEffect, useState } from 'react';

/* info WacOS reduce-motion 全局降级源（anim.rs:11-14 reduce_motion()）：
   响应式订阅 prefers-reduced-motion，运行时切换立即生效 */
export const useWacosReducedMotion = (): boolean => {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
};
