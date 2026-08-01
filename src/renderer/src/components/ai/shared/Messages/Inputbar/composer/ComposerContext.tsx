// info Composer 覆盖层上下文
// info 管理 Composer 的覆盖层（如 AskUserQuestion、PermissionRequest），
// info 支持优先级排序和焦点恢复
// info 基于 Cherry Studio ComposerContext.ts 设计迁移

import type { ReactNode } from 'react';
import { createContext, useContext, useMemo } from 'react';

// info 覆盖层渲染输入
export interface ComposerOverrideRenderInput {
  // info 可选的 CSS 类名
  className?: string;
}

// info 覆盖层定义
export interface ComposerOverride {
  // info 唯一标识
  id: string;
  // info 优先级（数值越大优先级越高）
  priority?: number;
  // info 渲染函数
  render: (input: ComposerOverrideRenderInput) => ReactNode;
}

// info Composer 上下文值
export interface ComposerContextValue {
  // info 当前活跃的覆盖层列表
  overrides?: readonly ComposerOverride[];
}

// info 创建 Composer 上下文
const ComposerContext = createContext<ComposerContextValue | null>(null);

// info Composer 上下文 Provider
export const ComposerContextProvider = ComposerContext.Provider;

// info 获取 Composer 上下文
export function useComposerContext(): ComposerContextValue | null {
  return useContext(ComposerContext);
}

// info 获取当前最高优先级的活跃覆盖层
export function useActiveComposerOverride(): ComposerOverride | null {
  const context = useComposerContext();
  return useMemo(() => selectActiveComposerOverride(context?.overrides), [context?.overrides]);
}

// info 从覆盖层列表中选出最高优先级的覆盖层
export function selectActiveComposerOverride(
  overrides: readonly ComposerOverride[] | null | undefined,
): ComposerOverride | null {
  if (!overrides?.length) return null;

  let active: ComposerOverride | null = null;
  for (const override of overrides) {
    if (!active || (override.priority ?? 0) > (active.priority ?? 0)) {
      active = override;
    }
  }

  return active;
}