// info RightPanelProvider — 右侧面板 capability 状态管理
// info 参考 RightPanelProvider 架构，简化实现
// info 开合状态与活跃面板持久化到 localStorage（跨窗口自动同步），下次进入自动恢复
import React, { createContext, useContext, useCallback, useMemo, type ReactNode } from 'react';
import type { RightPanelCapability, RightPanelContextValue } from './rightPanelTypes';
import { StorageKey } from '../../../../consts/storage';
import { useLatestStorageValue } from '../../../../hooks/useLatestStorageValue';

// info Context 定义（导出供 ChatShell 直接读取 open 状态，避免状态脱节）
export const RightPanelContext = createContext<RightPanelContextValue | null>(null);

// info Hook — 获取 RightPanel 上下文
export const useRightPanel = (): RightPanelContextValue => {
  const ctx = useContext(RightPanelContext);
  if (!ctx) {
    throw new Error('useRightPanel must be used within RightPanelProvider');
  }
  return ctx;
};

// info Provider Props
interface RightPanelProviderProps {
  // info 面板能力列表
  capabilities: RightPanelCapability[];
  // info 默认打开的第一个面板 ID（可选）
  defaultPanelId?: string;
  // info 子组件
  children: ReactNode;
}

/**
 * RightPanelProvider — 管理右侧面板的开合状态与活跃面板切换。
 *
 * 用法：
 * ```tsx
 * <RightPanelProvider capabilities={[...]}>
 *   <ChatShell ... />
 * </RightPanelProvider>
 * ```
 */
export const RightPanelProvider: React.FC<RightPanelProviderProps> = ({
  capabilities,
  defaultPanelId,
  children,
}) => {
  // info 面板是否打开（持久化，默认关闭）
  const [openValue, updateOpen] = useLatestStorageValue<boolean>(
    StorageKey.AiRightPanelOpen,
    false,
  );
  // info 收窄类型：localStorage 无值时回退默认关闭
  const open = openValue ?? false;

  // info 活跃面板 ID（持久化，默认选中第一个 capability 作为活跃面板，但面板默认关闭）
  const [activePanelIdValue, updateActivePanelId] = useLatestStorageValue<
    string | null
  >(StorageKey.AiRightPanelActivePanelId, defaultPanelId ?? capabilities[0]?.id ?? null);
  // info 收窄类型：localStorage 无值时回退到默认面板
  const activePanelId =
    activePanelIdValue ?? defaultPanelId ?? capabilities[0]?.id ?? null;

  // info 切换面板：打开/关闭/切换
  const togglePanel = useCallback(
    (panelId: string) => {
      // info 如果点击的是同一个面板，切换开合状态
      if (activePanelId === panelId) {
        updateOpen(!open);
        return;
      }
      // info 不同面板：打开新面板
      updateOpen(true);
      updateActivePanelId(panelId);
    },
    [activePanelId, open, updateOpen, updateActivePanelId],
  );

  // info 关闭面板
  const closePanel = useCallback(() => {
    updateOpen(false);
  }, [updateOpen]);

  // info 设置面板开合状态
  const setOpen = useCallback(
    (nextOpen: boolean) => {
      updateOpen(nextOpen);
    },
    [updateOpen],
  );

  // info 计算当前活跃面板能力
  const activeCapability = useMemo<RightPanelCapability | null>(() => {
    if (!activePanelId) return null;
    return capabilities.find((c) => c.id === activePanelId) ?? null;
  }, [capabilities, activePanelId]);

  // info 构建上下文值
  const contextValue = useMemo<RightPanelContextValue>(
    () => ({
      open,
      activePanelId,
      activeCapability,
      capabilities,
      togglePanel,
      closePanel,
      setOpen,
    }),
    [open, activePanelId, activeCapability, capabilities, togglePanel, closePanel, setOpen],
  );

  return (
    <RightPanelContext.Provider value={contextValue}>
      {children}
    </RightPanelContext.Provider>
  );
};