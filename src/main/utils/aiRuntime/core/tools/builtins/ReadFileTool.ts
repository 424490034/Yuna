// info ReadFileTool - AI SDK 读文件工具
// info 使用 tool() 包装 fileLookup 核心为 AI SDK 工具
// info 受 scope.hasFileAttachments 门控
// info 工具执行后调用 readFileModelOutput 转换结果为模型可见输出
// info 通过 AsyncLocalStorage 从请求上下文读取附件 allow-list

import { tool } from 'ai';
import { z } from 'zod';
import {
  READ_FILE_DESCRIPTION,
  lookupFile,
  readFileModelOutput,
  type ReadFileInput,
  type ReadFileResult,
} from '../../fileLookup';
import type { FileAttachmentRef } from '../../attachmentRouter';
import { getRequestContextValue } from '../../requestContext';
import type { ToolEntry } from '../types';

// info read_file 工具名称
export const READ_FILE_TOOL_NAME = 'read_file';

// info 输入 schema：filename 必填，offset/limit 可选
const readFileInputSchema = z
  .object({
    filename: z
      .string()
      .min(1)
      .describe('The name of the attached file to read (must match the attachment list).'),
    offset: z
      .number()
      .int()
      .min(0)
      .nullable()
      .optional()
      .describe('0-based character offset to start reading from. Omit to start from the beginning.'),
    limit: z
      .number()
      .int()
      .min(1)
      .nullable()
      .optional()
      .describe('Maximum number of characters to return. Omit for default page size.'),
  })
  .strict();

// info 从请求上下文读取附件 allow-list 的键名
const FILE_ATTACHMENTS_CONTEXT_KEY = 'fileAttachments';

// info 构建 read_file 工具实例
const readFileTool = tool({
  description: READ_FILE_DESCRIPTION,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  inputSchema: readFileInputSchema as any,
  execute: async (input: ReadFileInput, options): Promise<ReadFileResult> => {
    // info 从 AsyncLocalStorage 读取当前请求的附件 allow-list
    const attachments =
      getRequestContextValue<ReadonlyArray<FileAttachmentRef>>(
        FILE_ATTACHMENTS_CONTEXT_KEY,
      ) ?? [];

    // info 调用核心查找逻辑，传入 abortSignal 支持取消
    return lookupFile(input, { attachments }, options?.abortSignal);
  },
  toModelOutput: ({ output }) => readFileModelOutput(output as ReadFileResult),
});

// info 创建 read_file 工具的 ToolEntry
// info 门控：仅当当前请求携带文件附件时启用
export function createReadFileToolEntry(): ToolEntry {
  return {
    name: READ_FILE_TOOL_NAME,
    namespace: 'file',
    description: 'Read an attached file by filename - returns its text (paged for long files)',
    // info 始终内联，便于模型直接调用
    defer: 'never',
    tool: readFileTool,
    // info 仅当请求有文件附件时生效
    applies: (scope) => scope.hasFileAttachments === true,
  };
}

export type { ReadFileInput };
export type ReadFileToolOutput = ReadFileResult;

