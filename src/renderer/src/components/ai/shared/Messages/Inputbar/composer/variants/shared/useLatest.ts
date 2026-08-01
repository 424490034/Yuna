// info useLatest Hook — 返回始终持有最新值的 ref
// info 基于 Cherry Studio useLatest 设计迁移

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';

// info 同构 layout effect（SSR 安全）
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

// info 返回一个 ref，始终持有最新的 value
// info 注意：不在 render 阶段写入 ref，通过 layout effect 更新
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef<T>(value);
  useIsomorphicLayoutEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}