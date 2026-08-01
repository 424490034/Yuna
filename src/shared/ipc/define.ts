// info IPC 路由定义
// info 与 cherry-studio 的 src/shared/ipc/define.ts 对齐
// info 定义 IPC 路由的输入输出 Schema 结构

import type { ZodType } from 'zod';

// info 单个 IPC 请求路由定义
export interface RouteDef {
  input: ZodType;
  output: ZodType;
}

// info 声明一个请求路由（运行时恒等函数）
// info 确保路由的输入输出 Schema 在单一位置捕获
export const defineRoute = <D extends RouteDef>(def: D): D => def;