// info Composer 工具运行时类型定义
// info 定义工具状态、动作、上下文、渲染器、启动器等核心类型

import type React from 'react';
import type { ComposerToolLauncher, ComposerToolLauncherKind } from '../toolLauncher';
import type { ComposerSerializedToken } from '../types';
import type { ComposerToolContextValue } from './ComposerToolRuntimeProvider';

// info 翻译函数类型（项目未集成 i18n 框架，key 即最终文案）
export type ComposerToolTranslate = (key: string) => string;

// info Composer 工具作用域
export type ComposerToolScope = 'chat' | 'agent' | 'painting' | 'quick-assistant';

// info 作用域配置
export interface ComposerToolScopeConfig {
  // info 是否启用快捷面板
  enableQuickPanel?: boolean;
  // info 是否启用拖放
  enableDragDrop?: boolean;
}

// info 工具状态键（从 ComposerToolContextValue 中提取可读属性）
type ReadableKeys<T> = {
  [K in keyof T]: T[K] extends (...args: never[]) => never ? never : K;
}[keyof T];

// info 工具动作键（从 ComposerToolContextValue 中提取函数属性）
type ActionKeys<T> = {
  [K in keyof T]: T[K] extends (...args: never[]) => unknown ? K : never;
}[keyof T];

// info 工具按钮不应访问这些内部 API
// info toolsRegistry 和 triggers 属于 Dispatch 侧的 API 对象，不应暴露为工具可读状态
type ExcludedStateKeys = 'isExpanded' | 'toolsRegistry' | 'triggers';
type ExcludedActionKeys = 'setIsExpanded' | 'toolsRegistry' | 'triggers';

// info 工具可访问的状态键类型
export type ToolStateKeys = Exclude<ReadableKeys<ComposerToolContextValue>, ExcludedStateKeys>;

// info 工具可访问的动作键类型
export type ToolActionKeys = Exclude<ActionKeys<ComposerToolContextValue>, ExcludedActionKeys>;

// info 工具状态映射
export type ToolStateMap = Pick<ComposerToolContextValue, ToolStateKeys>;

// info 工具动作映射
export type ToolActionMap = Pick<ComposerToolContextValue, ToolActionKeys>;

// info 工具状态键
export type ToolStateKey = keyof ToolStateMap;

// info 工具动作键
export type ToolActionKey = keyof ToolActionMap;

// info 工具依赖配置
export interface ToolDependencies {
  // info 依赖的状态键列表
  state?: ToolStateKeys[];
  // info 依赖的动作键列表
  actions?: ToolActionKeys[];
}

// info 工具上下文
export interface ToolContext {
  // info 工具作用域
  scope: ComposerToolScope;
  // info 当前模型
  model?: { id: string; providerId: string; name: string };
  // info 当前 Provider（通过 model.providerId 从后端查询）
  provider?: { id: string; name: string };
  // info 会话信息
  session?: {
    agentId?: string;
    sessionId?: string;
    agentType?: string;
    // info Feature Agent 类型（edge/app/terminal 等，独立于 openclaw 体系）
    featureType?: string;
    // info 会话级斜杠命令列表（为空时工具回退到内置命令）
    slashCommands?: readonly string[];
  };
}

// info 工具启动器 API
export interface ToolLauncherApi {
  // info 注册启动器条目
  registerLaunchers: (entries: ComposerToolLauncher[]) => () => void;
}

// info 工具渲染上下文
export type ToolRenderContext<
  S extends readonly ToolStateKey[] = readonly ToolStateKey[],
  A extends readonly ToolActionKey[] = readonly ToolActionKey[],
> = ToolContext & {
  // info 注入的状态
  state: Pick<ToolStateMap, S[number]>;
  // info 注入的动作
  actions: Pick<ToolActionMap, A[number]>;
  // info 启动器 API
  launcher: ToolLauncherApi;
  // info 翻译函数（项目未集成 i18n，当前为恒等实现，key 即文案）
  t: ComposerToolTranslate;
};

// info 工具菜单贡献
export interface ToolComposerMenuContribution<
  S extends readonly ToolStateKey[] = readonly ToolStateKey[],
  A extends readonly ToolActionKey[] = readonly ToolActionKey[],
> {
  // info 创建菜单项
  createItems: (context: ToolRenderContext<S, A>) => ComposerToolLauncher[];
}

// info 工具工具栏贡献（稳定的工具栏标识，用于可固定工具）
export interface ToolComposerToolbarContribution {
  // info 工具栏标识
  id: string;
  // info 启动器类型
  kind: ComposerToolLauncherKind;
  // info 排序权重
  order: number;
  // info 图标
  icon: React.ReactNode;
}

// info 工具 Token 贡献（编辑器 Token 与状态同步）
export interface ToolTokenContribution<
  S extends readonly ToolStateKey[] = readonly ToolStateKey[],
  A extends readonly ToolActionKey[] = readonly ToolActionKey[],
> {
  // info 当编辑器管理的 Token 变更时，通过 context.actions 调和状态
  // info 每个工具仅修剪/重新添加自己的 Token 类型（file/knowledge/skill）
  reconcile: (
    draftTokens: readonly ComposerSerializedToken[],
    context: ToolRenderContext<S, A>,
  ) => void;
}

// info 工具运行时贡献
export interface ToolComposerContribution<
  S extends readonly ToolStateKey[] = readonly ToolStateKey[],
  A extends readonly ToolActionKey[] = readonly ToolActionKey[],
> {
  // info 菜单项贡献（Composer "+" 弹出菜单和 "/" 根建议条目）
  menuItems?: ToolComposerMenuContribution<S, A>;
  // info 运行时组件（需要 hooks 或副作用来注册菜单项、选择器或活跃控件的工具）
  runtime?: React.ComponentType<{ context: ToolRenderContext<S, A> }>;
  // info 编辑器 Token 调和（由 useComposerTokenReconcile 使用）
  tokens?: ToolTokenContribution<S, A>;
}

// info 工具定义
export interface ToolDefinition<
  S extends readonly ToolStateKey[] = readonly ToolStateKey[],
  A extends readonly ToolActionKey[] = readonly ToolActionKey[],
> {
  // info 工具唯一标识
  key: string;
  // info 工具标签（字符串或翻译函数）
  label: string | ((t: ComposerToolTranslate) => string);
  // info 可见性条件
  condition?: (context: ToolContext) => boolean;
  // info 可见作用域
  visibleInScopes?: ComposerToolScope[];
  // info 默认隐藏
  defaultHidden?: boolean;
  // info 依赖
  dependencies?: {
    state?: S;
    actions?: A;
  };
  // info Composer 贡献
  composer?: ToolComposerContribution<S, A>;
}

// info 创建工具定义的辅助函数
export function defineTool<
  S extends readonly ToolStateKey[],
  A extends readonly ToolActionKey[],
>(tool: ToolDefinition<S, A>): ToolDefinition<S, A> {
  return tool;
}