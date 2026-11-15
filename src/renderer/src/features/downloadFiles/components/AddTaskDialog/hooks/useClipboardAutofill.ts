import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormInstance } from 'antd';
import {
  parseClipboardLinks,
  readClipboardAutofillSetting,
  writeClipboardAutofillSetting,
} from '../clipboard';
import type { AddTaskFormValues } from '../types';

/** 剪贴板自动填充参数 */
export interface UseClipboardAutofillParams {
  /** 对话框是否打开 */
  open: boolean;
  /** 是否已有外部预填内容 */
  blocked: boolean;
  /** 表单实例 */
  form: Pick<
    FormInstance<AddTaskFormValues>,
    'getFieldValue' | 'setFieldsValue'
  >;
}

/** 剪贴板自动填充结果 */
export interface UseClipboardAutofillResult {
  /** 是否启用自动填充 */
  autoFill: boolean;
  /** 切换自动填充开关 */
  setAutoFill: (enabled: boolean) => void;
}

/**
 * 打开新建任务时按开关读取剪贴板
 * 仅当剪贴板内所有行都有效且当前没有草稿时填充
 * @param params 自动填充参数
 * @returns 开关状态
 */
export const useClipboardAutofill = ({
  open,
  blocked,
  form,
}: UseClipboardAutofillParams): UseClipboardAutofillResult => {
  const [autoFill, setAutoFillState] = useState(
    readClipboardAutofillSetting,
  );
  // 读取请求序号，避免异步返回后覆盖新状态
  const requestRef = useRef(0);

  /** 切换并持久化开关 */
  const setAutoFill = useCallback((enabled: boolean) => {
    writeClipboardAutofillSetting(enabled);
    setAutoFillState(enabled);
  }, []);

  /** 读取剪贴板并按需填充 */
  const applyClipboard = useCallback(async () => {
    if (!open || !autoFill || blocked) {
      return;
    }
    if (String(form.getFieldValue('urls') ?? '').trim()) {
      return;
    }
    if (!navigator.clipboard?.readText) {
      return;
    }
    const request = requestRef.current + 1;
    requestRef.current = request;
    try {
      const text = await navigator.clipboard.readText();
      if (request !== requestRef.current || !open || !autoFill) {
        return;
      }
      const links = parseClipboardLinks(text);
      if (!links) {
        return;
      }
      // 读取期间用户可能已开始输入，保留用户草稿
      if (String(form.getFieldValue('urls') ?? '').trim()) {
        return;
      }
      form.setFieldsValue({ urls: links.join('\n') });
    } catch {
      // 剪贴板不可用时保持空表单
    }
  }, [autoFill, blocked, form, open]);

  useEffect(() => {
    void applyClipboard();
    return () => {
      requestRef.current += 1;
    };
  }, [applyClipboard]);

  return { autoFill, setAutoFill };
};
