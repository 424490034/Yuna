// info 后端同步数据校验 Schemas
// info 用于 draft/message/toolbar/quickPhrase 等端点的请求数据校验

import { z } from 'zod';

// info 草稿数据校验
export const draftSaveSchema = z.object({
  // info 话题 ID（必填，非空字符串）
  topicId: z.string().min(1, '话题 ID 不能为空'),
  // info 草稿内容
  draft: z.object({
    // info 草稿文本内容
    text: z.string().max(100000, '草稿内容不能超过 100000 字符'),
    // info 草稿 token 列表
    tokens: z
      .array(
        z.object({
          type: z.string(),
          content: z.string(),
          position: z.number().int().nonnegative(),
        }),
      )
      .optional(),
  }),
});

// info 草稿加载请求校验
export const draftLoadSchema = z.object({
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
});

// info 草稿删除请求校验
export const draftRemoveSchema = z.object({
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
});

// info 输入历史查询请求校验
export const inputHistoryQuerySchema = z.object({
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
  // info 返回条数限制（1-200）
  limit: z.number().int().min(1).max(200).optional().default(50),
  // info 分页游标
  cursor: z.string().optional(),
});

// info 消息编辑请求校验
export const messageEditSchema = z.object({
  // info 消息 ID
  messageId: z.string().min(1, '消息 ID 不能为空'),
  // info 新内容
  newContent: z.string().min(1, '新内容不能为空').max(500000, '新内容不能超过 500000 字符'),
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
});

// info 消息 Fork 请求校验
export const messageForkSchema = z.object({
  // info 消息 ID
  messageId: z.string().min(1, '消息 ID 不能为空'),
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
});

// info 工具栏配置保存请求校验
export const toolbarConfigSaveSchema = z.object({
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
  // info 固定工具 ID 列表
  pinnedIds: z.array(z.string()).max(50, '固定工具数量不能超过 50'),
});

// info 工具栏配置加载请求校验
export const toolbarConfigLoadSchema = z.object({
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
});

// info 快捷短语列表查询校验
export const quickPhraseListSchema = z.object({
  // info 可选的搜索关键词
  search: z.string().optional(),
});

// info 快捷短语创建请求校验
export const quickPhraseCreateSchema = z.object({
  // info 标签（显示名称）
  label: z.string().min(1, '标签不能为空').max(100, '标签不能超过 100 字符'),
  // info 短语内容
  text: z.string().min(1, '内容不能为空').max(5000, '内容不能超过 5000 字符'),
});

// info 快捷短语更新请求校验
export const quickPhraseUpdateSchema = z.object({
  // info 短语 ID
  id: z.string().min(1, 'ID 不能为空'),
  // info 标签（可选）
  label: z.string().min(1).max(100).optional(),
  // info 短语内容（可选）
  text: z.string().min(1).max(5000).optional(),
});

// info 输入历史记录请求校验
export const inputHistoryRecordSchema = z.object({
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
  // info 消息 ID
  messageId: z.string().min(1, '消息 ID 不能为空'),
  // info 消息文本
  text: z.string().min(1, '文本不能为空').max(500000, '文本不能超过 500000 字符'),
});

// info 消息撤回编辑请求校验
export const messageUndoEditSchema = z.object({
  // info 消息 ID
  messageId: z.string().min(1, '消息 ID 不能为空'),
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
});

// info 快捷短语删除请求校验
export const quickPhraseDeleteSchema = z.object({
  // info 短语 ID
  id: z.string().min(1, 'ID 不能为空'),
});

// info 通用校验请求体函数
export function validateRequestBody<T>(
  body: unknown,
  schema: z.ZodSchema<T>,
): { success: true; data: T } | { success: false; errors: Array<{ field: string; message: string }> } {
  const result = schema.safeParse(body);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return {
    success: false,
    errors: result.error.issues.map((e: z.ZodIssue) => ({
      field: e.path.join('.'),
      message: e.message,
    })),
  };
}