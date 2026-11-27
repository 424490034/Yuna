/**
 * usePetMenuItems.test.tsx — 第三方菜单项推送订阅测试。
 * 覆盖：无推送时为空数组；推送到达整表覆盖；非数组负载忽略；卸载后停止更新。
 */
jest.mock('../../consts/animations', () => ({
  ANIMATION_GROUPS: new Proxy({}, { get: (_target, prop: string) => prop }),
}));

import { act, renderHook } from '@testing-library/react';
import { usePetMenuItems } from '../usePetMenuItems';
import { PET_MENU_ITEMS_EVENT, type PetThirdMenuItem } from '../../petMenuModel';

/** ipcRenderer.on 监听器桩（记录回调供手动派发） */
let onHandler: ((...args: PetThirdMenuItem[][]) => void) | null = null;

describe('usePetMenuItems 推送订阅', () => {
  beforeEach(() => {
    onHandler = null;
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: {
        ipcRenderer: {
          // info preload ipcRenderer.on 展开透传（func(...args)），首参即负载
          on: (_channel: string, func: (...args: PetThirdMenuItem[][]) => void) => {
            onHandler = func;
            return () => {
              onHandler = null;
            };
          },
        },
      },
    });
  });

  it('初始为空数组（无推送）', () => {
    const { result } = renderHook(() => usePetMenuItems());
    expect(result.current).toEqual([]);
  });

  it('推送到达整表覆盖', () => {
    const { result } = renderHook(() => usePetMenuItems());
    act(() => {
      onHandler?.([
        { owner: '插件A', label: '翻译' },
        { owner: '插件B', label: '总结' },
      ]);
    });
    expect(result.current).toEqual([
      { owner: '插件A', label: '翻译' },
      { owner: '插件B', label: '总结' },
    ]);
    act(() => {
      onHandler?.([{ owner: '插件C', label: '校对' }]);
    });
    expect(result.current).toEqual([{ owner: '插件C', label: '校对' }]);
  });

  it('非数组负载忽略（保持现状）', () => {
    const { result } = renderHook(() => usePetMenuItems());
    act(() => {
      onHandler?.(undefined as unknown as PetThirdMenuItem[]);
    });
    expect(result.current).toEqual([]);
  });

  it('卸载后停止更新', () => {
    const { result, unmount } = renderHook(() => usePetMenuItems());
    /** 卸载前捕获处理器 */
    const handler = onHandler;
    unmount();
    expect(onHandler).toBeNull();
    // info 卸载后旧处理器不再触发（引用已解绑），此处仅防御性确认不抛错
    expect(() => handler?.([])).not.toThrow();
    expect(result.current).toEqual([]);
  });
});
