// info 提供 ActionSurface、ActionDescriptor、CommandDescriptor、ActionAvailability 等核心类型

import type { ReactNode } from 'react';

// info 操作表面类型
export type ActionSurface = 'menu' | 'toolbar' | 'shortcut';

// info 操作可用性
export interface ActionAvailability {
  visible: boolean;
  enabled: boolean;
  reason?: string;
}

// info 可用性输入（可以是布尔值或完整对象）
export type ActionAvailabilityInput = boolean | ActionAvailability;

// info 操作确认弹窗配置
export interface ActionConfirm {
  title: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

// info 命令描述符
export interface CommandDescriptor<TContext> {
  id: string;
  run: (context: TContext) => void | Promise<void>;
  availability?: (context: TContext) => ActionAvailabilityInput;
}

// info 操作描述符
export interface ActionDescriptor<TContext> {
  id: string;
  commandId?: string;
  label: string | ((context: TContext) => string);
  icon?: ReactNode | ((context: TContext) => ReactNode);
  group?: string;
  order: number;
  surface: ActionSurface;
  danger?: boolean;
  shortcut?: string[];
  children?: ActionDescriptor<TContext>[];
  confirm?: ActionConfirm | ((context: TContext) => ActionConfirm | undefined);
  disabled?: (context: TContext) => boolean;
  availability?: (context: TContext) => ActionAvailabilityInput;
}

// info 解析后的操作（availability 已计算）
export interface ResolvedAction<TContext> {
  id: string;
  commandId?: string;
  label: string;
  icon?: ReactNode;
  group?: string;
  order: number;
  surface: ActionSurface;
  danger?: boolean;
  shortcut?: string[];
  children: ResolvedAction<TContext>[];
  confirm?: ActionConfirm;
  availability: ActionAvailability;
}

// info 解析上下文
export interface ResolveContext<TContext> {
  context: TContext;
  surface?: ActionSurface;
}