import { useEffect } from 'react';
import type { MutableRefObject } from 'react';
import type { Terminal } from '@xterm/xterm';
import { createTerminalImageAddon } from '../../terminalShared/terminalImageAddon';

/** 编辑器终端图片 addon 依赖：终端引用与会话标识 */
export interface PtyTerminalImageAddonDeps {
  termRef: MutableRefObject<Terminal | null>;
  sessionId: string;
}

/**
 * 为编辑器终端挂载带存储上限的图片 addon：
 * 卸载时释放图片缓存与 canvas，终端随引擎销毁时 addon.dispose 幂等无副作用。
 */
export function usePtyTerminalImageAddon(deps: PtyTerminalImageAddonDeps): void {
  const { termRef, sessionId } = deps;

  useEffect(() => {
    const term = termRef.current;
    if (!term) {
      return undefined;
    }
    const addon = createTerminalImageAddon();
    term.loadAddon(addon);
    return () => {
      // 先清空图片存储与 canvas，再卸载 addon；引擎已释放终端时同样幂等
      addon.reset();
      addon.dispose();
    };
  }, [sessionId, termRef]);
}
