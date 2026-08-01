// info 前端数据校验单元测试
// info 测试 validateData、validateField、useValidatedSubmit hook

import { renderHook, act } from '@testing-library/react';
import {
  validateData,
  validateField,
  useValidatedSubmit,
  draftSaveSchema,
  messageEditSchema,
  toolbarConfigSchema,
  quickPhraseSchema,
  inputHistorySchema,
} from '../validation';
import { z } from 'zod';

describe('validation', () => {
  describe('validateData', () => {
    // info 测试有效数据
    it('应该在数据有效时返回 valid: true', () => {
      const result = validateData(
        { topicId: 'topic-1', text: 'hello' },
        draftSaveSchema,
      );

      expect(result.valid).toBe(true);
      expect(result.data).toEqual({ topicId: 'topic-1', text: 'hello' });
    });

    // info 测试缺失必填字段
    it('应该在缺少必填字段时返回 valid: false', () => {
      const result = validateData({ text: 'hello' }, draftSaveSchema);

      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors!.length).toBeGreaterThan(0);
    });

    // info 测试字段类型错误
    it('应该在字段类型错误时返回校验错误', () => {
      const result = validateData(
        { topicId: 123, text: 'hello' },
        draftSaveSchema,
      );

      expect(result.valid).toBe(false);
      expect(result.errors!.some((e) => e.field === 'topicId')).toBe(true);
    });

    // info 测试空字符串
    it('应该在必填字段为空字符串时返回错误', () => {
      const result = validateData({ topicId: '', text: 'hello' }, draftSaveSchema);

      expect(result.valid).toBe(false);
    });

    // info 测试超长文本
    it('应该在文本超过最大长度时返回错误', () => {
      const longText = 'a'.repeat(100001);
      const result = validateData(
        { topicId: 'topic-1', text: longText },
        draftSaveSchema,
      );

      expect(result.valid).toBe(false);
    });

    // info 测试消息编辑 schema
    it('应该正确校验消息编辑数据', () => {
      const valid = validateData(
        { messageId: 'msg-1', newContent: 'updated', topicId: 'topic-1' },
        messageEditSchema,
      );
      expect(valid.valid).toBe(true);

      const invalid = validateData(
        { messageId: '', newContent: 'updated', topicId: 'topic-1' },
        messageEditSchema,
      );
      expect(invalid.valid).toBe(false);
    });

    // info 测试工具栏配置 schema
    it('应该正确校验工具栏配置数据', () => {
      const valid = validateData(
        { topicId: 'topic-1', pinnedIds: ['tool-1', 'tool-2'] },
        toolbarConfigSchema,
      );
      expect(valid.valid).toBe(true);

      const tooMany = validateData(
        {
          topicId: 'topic-1',
          pinnedIds: Array.from({ length: 51 }, (_, i) => `tool-${i}`),
        },
        toolbarConfigSchema,
      );
      expect(tooMany.valid).toBe(false);
    });

    // info 测试快捷短语 schema
    it('应该正确校验快捷短语数据', () => {
      const valid = validateData(
        { label: '常用回复', text: '感谢您的反馈' },
        quickPhraseSchema,
      );
      expect(valid.valid).toBe(true);

      const invalid = validateData(
        { label: '', text: 'content' },
        quickPhraseSchema,
      );
      expect(invalid.valid).toBe(false);
    });

    // info 测试输入历史 schema（带默认值）
    it('应该正确校验输入历史查询数据（含默认值）', () => {
      const valid = validateData({ topicId: 'topic-1' }, inputHistorySchema);
      expect(valid.valid).toBe(true);
      expect(valid.data!.limit).toBe(50);
    });
  });

  describe('validateField', () => {
    // info 测试有效字段
    it('应该在字段有效时返回 null', () => {
      const result = validateField('hello', z.string().min(1));
      expect(result).toBeNull();
    });

    // info 测试无效字段
    it('应该在字段无效时返回错误对象', () => {
      const result = validateField('', z.string().min(1, '不能为空'));
      expect(result).not.toBeNull();
      expect(result!.message).toBe('不能为空');
    });
  });

  describe('useValidatedSubmit', () => {
    // info 测试成功提交
    it('应该在校验通过后调用 submitFn 并返回结果', async () => {
      const submitFn = jest.fn().mockResolvedValue({ success: true });
      const { result } = renderHook(() =>
        useValidatedSubmit(draftSaveSchema, submitFn),
      );

      await act(async () => {
        const submitResult = await result.current.submit({
          topicId: 'topic-1',
          text: 'hello',
        });
        expect(submitResult).toEqual({ success: true });
      });

      expect(submitFn).toHaveBeenCalledWith({
        topicId: 'topic-1',
        text: 'hello',
      });
      expect(result.current.errors).toHaveLength(0);
    });

    // info 测试校验失败时不提交
    it('应该在校验失败时不调用 submitFn 并设置 errors', async () => {
      const submitFn = jest.fn();
      const { result } = renderHook(() =>
        useValidatedSubmit(draftSaveSchema, submitFn),
      );

      await act(async () => {
        const submitResult = await result.current.submit({
          topicId: '',
          text: 'hello',
        });
        expect(submitResult).toBeNull();
      });

      expect(submitFn).not.toHaveBeenCalled();
      expect(result.current.errors.length).toBeGreaterThan(0);
    });

    // info 测试提交异常处理
    it('应该在提交异常时捕获错误并设置 errors', async () => {
      const submitFn = jest.fn().mockRejectedValue(new Error('网络错误'));
      const { result } = renderHook(() =>
        useValidatedSubmit(draftSaveSchema, submitFn),
      );

      await act(async () => {
        const submitResult = await result.current.submit({
          topicId: 'topic-1',
          text: 'hello',
        });
        expect(submitResult).toBeNull();
      });

      expect(result.current.errors.length).toBeGreaterThan(0);
      expect(result.current.errors[0].field).toBe('_submit');
    });

    // info 测试清除错误
    it('应该能清除校验错误', async () => {
      const submitFn = jest.fn();
      const { result } = renderHook(() =>
        useValidatedSubmit(draftSaveSchema, submitFn),
      );

      await act(async () => {
        await result.current.submit({ topicId: '', text: 'hello' });
      });
      expect(result.current.errors.length).toBeGreaterThan(0);

      act(() => {
        result.current.clearErrors();
      });
      expect(result.current.errors).toHaveLength(0);
    });

    // info 测试提交中状态
    it('应该在提交期间设置 isSubmitting 为 true', async () => {
      let resolveSubmit: (value: unknown) => void;
      const submitPromise = new Promise((resolve) => {
        resolveSubmit = resolve;
      });
      const submitFn = jest.fn().mockReturnValue(submitPromise);
      const { result } = renderHook(() =>
        useValidatedSubmit(draftSaveSchema, submitFn),
      );

      let submitResult: Promise<unknown>;
      await act(async () => {
        submitResult = result.current.submit({
          topicId: 'topic-1',
          text: 'hello',
        })!;
      });

      expect(result.current.isSubmitting).toBe(true);

      await act(async () => {
        resolveSubmit!({ success: true });
        await submitResult!;
      });

      expect(result.current.isSubmitting).toBe(false);
    });
  });
});