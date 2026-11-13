import { useEffect } from 'react';
import type { FormInstance } from 'antd';
import { analyzeDownloadInput } from '../../../../../../../shared/lib/download-source-input';
import type { AddTaskFormValues, TaskPrefillInput } from '../types';

/** 新建任务水合参数 */
export interface UseAddTaskHydrationParams {
  /** 对话框是否打开 */
  open: boolean;
  /** 外部协议链接 */
  pendingUrl: string | null;
  /** 重试预填数据 */
  prefill: TaskPrefillInput | null;
  /** 默认保存目录 */
  defaultDir: string;
  /** 表单实例 */
  form: FormInstance<AddTaskFormValues>;
  /** 清除外部链接 */
  clearPendingUrl: () => void;
  /** 切换标签页 */
  setTab: (tab: 'links' | 'torrent') => void;
  /** 展开高级选项 */
  setAdvancedOpen: (open: boolean) => void;
}

/**
 * 新建任务打开时的默认值、外部链接与剪贴板水合
 * @param params 水合参数
 */
export const useAddTaskHydration = ({
  open,
  pendingUrl,
  prefill,
  defaultDir,
  form,
  clearPendingUrl,
  setTab,
  setAdvancedOpen,
}: UseAddTaskHydrationParams): void => {
  // 打开时写入默认目录，重试预填时保留原目录
  useEffect(() => {
    if (open && defaultDir && !prefill) {
      form.setFieldsValue({ dir: defaultDir });
    }
  }, [open, defaultDir, form, prefill]);

  // 重试预填数据自动回填
  useEffect(() => {
    if (!open || !prefill) {
      return;
    }
    setTab('links');
    form.setFieldsValue({
      urls: prefill.url,
      dir: prefill.dir,
      filename: prefill.filename,
      split: prefill.split,
      userAgent: prefill.userAgent,
      referer: prefill.referer,
      allProxy: prefill.allProxy,
      cookie: prefill.cookie,
      authorization: prefill.authorization,
      headers: prefill.headers,
    });
    // 预填包含高级字段时自动展开，便于核对参数
    const hasAdvancedValues = [
      prefill.filename,
      prefill.split,
      prefill.userAgent,
      prefill.referer,
      prefill.allProxy,
      prefill.cookie,
      prefill.authorization,
      prefill.headers,
    ].some((value) => value !== undefined && value !== '');
    if (hasAdvancedValues) {
      setAdvancedOpen(true);
    }
  }, [open, prefill, form, setTab, setAdvancedOpen]);

  // 外部协议链接自动填入
  useEffect(() => {
    if (!open || !pendingUrl) {
      return;
    }
    setTab('links');
    form.setFieldsValue({ urls: pendingUrl });
    clearPendingUrl();
  }, [open, pendingUrl, form, setTab, clearPendingUrl]);

  // 打开时读取剪贴板链接，仅在所有行均可提交时填入
  useEffect(() => {
    if (!open || pendingUrl || prefill || !navigator.clipboard?.readText) {
      return;
    }
    void navigator.clipboard
      .readText()
      .then((text) => {
        // 已有外部链接或用户输入时不覆盖
        if (String(form.getFieldValue('urls') ?? '').trim()) {
          return;
        }
        const lines = analyzeDownloadInput(text.trim());
        if (lines.length > 0 && lines.every((line) => line.valid)) {
          form.setFieldsValue({
            urls: lines.map((line) => line.url).join('\n'),
          });
        }
      })
      .catch(() => undefined);
  }, [open, pendingUrl, prefill, form]);
};
