import { useEffect, RefObject } from 'react';

type MutationObserverProps = {
  targetRef: RefObject<Element | null>; // 使用 RefObject 来指定传入的 DOM 元素引用
  callback: MutationCallback; // MutationObserver 回调类型
  options: MutationObserverInit; // MutationObserver 选项
};

export const useMutationObserver = ({
  targetRef,
  callback,
  options,
}: MutationObserverProps) => {
  useEffect(() => {
    const targetNode = targetRef.current;
    if (!targetNode) return;

    const observer = new MutationObserver(callback);

    observer.observe(targetNode, options);

    // 清理
    return () => {
      observer.disconnect();
    };
  }, [targetRef, callback, options]);
};
