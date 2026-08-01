// info IPC 路由公共 Schema 定义
// info 与 cherry-studio 的 src/shared/ipc/schemas/common.ts 对齐
// info 定义跨路由模块共享的 Zod Schema

import * as z from 'zod';

// info 共享的二进制数据 Schema
export const uint8ArraySchema = z.custom<Uint8Array>(
  (value) => value instanceof Uint8Array,
  {
    message: 'Expected Uint8Array',
  },
);

// info OperationResult 的 Zod Schema
// info 失败时携带 message，成功时不携带额外字段
export const operationResultSchema = z.discriminatedUnion('success', [
  z.object({ success: z.literal(true) }),
  z.object({ success: z.literal(false), message: z.string() }),
]);