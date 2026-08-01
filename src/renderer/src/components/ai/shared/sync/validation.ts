// info 前端统一数据校验框架
// info 提供 Zod schemas、useValidatedSubmit hook、数据校验工具函数

import { useCallback, useMemo, useState } from 'react';
import { z } from 'zod';
import { ValidationError, ValidationResult } from './types';

// info 草稿保存校验 schema
export const draftSaveSchema = z.object({
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
  // info 草稿内容
  text: z.string().max(100000, '草稿内容不能超过 100000 字符'),
});

// info 消息编辑校验 schema
export const messageEditSchema = z.object({
  // info 消息 ID
  messageId: z.string().min(1, '消息 ID 不能为空'),
  // info 新内容
  newContent: z.string().min(1, '新内容不能为空').max(500000, '内容不能超过 500000 字符'),
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
});

// info 工具栏配置校验 schema
export const toolbarConfigSchema = z.object({
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
  // info 固定工具 ID 列表
  pinnedIds: z.array(z.string()).max(50, '固定工具数量不能超过 50'),
});

// info 快捷短语校验 schema
export const quickPhraseSchema = z.object({
  // info 标签
  label: z.string().min(1, '标签不能为空').max(100, '标签不能超过 100 字符'),
  // info 内容
  text: z.string().min(1, '内容不能为空').max(5000, '内容不能超过 5000 字符'),
});

// info 输入历史查询校验 schema
export const inputHistorySchema = z.object({
  // info 话题 ID
  topicId: z.string().min(1, '话题 ID 不能为空'),
  // info 返回条数限制
  limit: z.number().int().min(1).max(200).optional().default(50),
});

// info 通用数据校验函数
export function validateData<T>(
  data: unknown,
  schema: z.ZodSchema<T>,
): ValidationResult<T> {
  const result = schema.safeParse(data);
  if (result.success) {
    return { valid: true, data: result.data };
  }
  return {
    valid: false,
    errors: result.error.issues.map((e: z.ZodIssue) => ({
      field: e.path.join('.'),
      message: e.message,
    })),
  };
}

// info 校验单个字段
export function validateField<T>(
  value: unknown,
  schema: z.ZodSchema<T>,
): ValidationError | null {
  const result = schema.safeParse(value);
  if (result.success) {
    return null;
  }
  return {
    field: '',
    message: result.error.issues[0]?.message ?? '校验失败',
  };
}

// info 带校验的提交 Hook
// info 提交前自动校验数据，校验失败时返回错误不提交
export function useValidatedSubmit<TInput, TOutput>(
  schema: z.ZodSchema<TInput>,
  submitFn: (data: TInput) => Promise<TOutput>,
): {
  // info 提交状态
  isSubmitting: boolean;
  // info 校验错误
  errors: ValidationError[];
  // info 执行提交（自动校验）
  submit: (data: TInput) => Promise<TOutput | null>;
  // info 清除校验错误
  clearErrors: () => void;
} {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<ValidationError[]>([]);

  // info 清除校验错误
  const clearErrors = useCallback(() => {
    setErrors([]);
  }, []);

  // info 执行提交
  const submit = useCallback(
    async (data: TInput): Promise<TOutput | null> => {
      // info 提交前校验
      const validation = validateData(data, schema);
      if (!validation.valid) {
        setErrors(validation.errors ?? []);
        return null;
      }

      // info 校验通过，清除错误并执行提交
      setErrors([]);
      setIsSubmitting(true);
      try {
        const result = await submitFn(validation.data!);
        return result;
      } catch (err) {
        // info 捕获提交异常
        const message = err instanceof Error ? err.message : '提交失败';
        setErrors([{ field: '_submit', message }]);
        return null;
      } finally {
        setIsSubmitting(false);
      }
    },
    [schema, submitFn],
  );

  return useMemo(
    () => ({
      isSubmitting,
      errors,
      submit,
      clearErrors,
    }),
    [isSubmitting, errors, submit, clearErrors],
  );
}