// info OpenClaw 网关运行时 IPC 路由 Schema 定义
// info 与 cherry-studio 的 src/shared/ipc/schemas/openclaw.ts 对齐
// info 定义 OpenClaw 网关的启动/停止/状态/同步配置路由

import * as z from 'zod';

import { defineRoute } from '../define';
import { operationResultSchema } from './common';

// info OpenClaw 请求路由 Schema
export const openclawRequestSchemas = {
  // info 启动 OpenClaw 网关
  'openclaw.start_gateway': defineRoute({
    input: z.object({
      port: z.number().int().min(1).max(65535).optional(),
    }),
    output: operationResultSchema,
  }),
  // info 停止 OpenClaw 网关
  'openclaw.stop_gateway': defineRoute({
    input: z.void(),
    output: operationResultSchema,
  }),
  // info 获取 OpenClaw 网关状态
  'openclaw.get_status': defineRoute({
    input: z.void(),
    output: z.object({
      status: z.enum(['stopped', 'starting', 'running', 'error']),
    }),
  }),
  // info 获取 OpenClaw Dashboard URL
  'openclaw.get_dashboard_url': defineRoute({
    input: z.void(),
    output: z.string(),
  }),
  // info 同步 OpenClaw 配置
  'openclaw.sync_config': defineRoute({
    input: z.object({
      uniqueModelId: z.string(),
      port: z.number().optional(),
    }),
    output: operationResultSchema,
  }),
};