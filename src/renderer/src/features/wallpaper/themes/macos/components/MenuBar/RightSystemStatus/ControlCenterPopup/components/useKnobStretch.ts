import { useCallback, useEffect, useRef } from 'react';

/* info WacOS CC knob 拖伸形变（central.rs:3399,364）：
   拖动时 stretch = min(0.32, |dx|·0.018)，knob w·(1+s) / h·(1−0.35s)，
   τ90ms 指数衰减回弹（central.rs:364 decay）；松手复原 */

const TAU_MS = 90;

export const useKnobStretch = (
  containerRef: React.RefObject<HTMLElement | null>,
) => {
  // info 当前拖动的 handle 元素与起点
  const stateRef = useRef<{
    handle: HTMLElement | null;
    x0: number;
    stretch: number;
    raf: number;
  } | null>(null);

  const findHandle = useCallback((): HTMLElement | null => {
    const container = containerRef.current;
    if (!container) return null;
    return container.querySelector<HTMLElement>('.ant-slider-handle');
  }, [containerRef]);

  const applyStretch = useCallback((s: number) => {
    const handle = stateRef.current?.handle;
    if (!handle) return;
    handle.style.width = `${20 * (1 + s)}px`;
    handle.style.height = `${16 * (1 - 0.35 * s)}px`;
    handle.style.borderRadius = '8px';
  }, []);

  const stop = useCallback(() => {
    const st = stateRef.current;
    if (!st) return;
    if (st.raf) cancelAnimationFrame(st.raf);
    // info τ90ms 指数回弹到 0（central.rs:364）
    const handle = st.handle;
    const s0 = st.stretch;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min((now - start) / TAU_MS, 1);
      /* 指数逼近：s(t) = s0·e^(−t/τ)，τ 内衰减到 37% 后直接归位 */
      const decay = t >= 1 ? 0 : s0 * Math.exp(-t);
      if (handle) applyStretch(decay);
      if (t < 1) {
        if (stateRef.current) {
          stateRef.current.raf = requestAnimationFrame(tick);
        }
      } else if (handle) {
        handle.style.width = '';
        handle.style.height = '';
      }
    };
    stateRef.current = { handle, x0: st.x0, stretch: 0, raf: 0 };
    st.raf = requestAnimationFrame(tick);
  }, [applyStretch]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const onDown = (e: MouseEvent) => {
      const handle = findHandle();
      if (!handle) return;
      const target = e.target as HTMLElement;
      if (!handle.contains(target) && target !== handle) return;
      stateRef.current = { handle, x0: e.clientX, stretch: 0, raf: 0 };

      const onMove = (ev: MouseEvent) => {
        const st = stateRef.current;
        if (!st) return;
        // info stretch = min(0.32, |dx|·0.018)（central.rs:3399）
        const s = Math.min(0.32, Math.abs(ev.clientX - st.x0) * 0.018);
        st.stretch = s;
        applyStretch(s);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        stop();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    container.addEventListener('mousedown', onDown);
    return () => {
      container.removeEventListener('mousedown', onDown);
      stop();
    };
  }, [applyStretch, containerRef, findHandle, stop]);
};
