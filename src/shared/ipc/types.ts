// info IPC 类型定义
// info 与 cherry-studio 的 src/shared/ipc/types.ts 对齐
// info 定义 IPC 上下文、处理器映射等类型

import type * as z from 'zod';

import type { RouteDef } from './define';

// info 窗口 ID 类型
export type WindowId = string;

// info IPC 上下文（调用方窗口标识）
export interface IpcContext {
  // info 调用方窗口的 WindowId
  senderId: WindowId | null;
}

// info 请求 Schema 集的处理器映射
export type IpcHandlersFor<S extends Record<string, RouteDef>> = {
  [R in keyof S]: (input: z.infer<S[R]['input']>, ctx: IpcContext) => Promise<z.infer<S[R]['output']>>;
};