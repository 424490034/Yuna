/**
 * 语音讨论附件读取 hook：antd Upload beforeUpload 拦截 → 本地读文本 → client.sendAttachment 上行。
 * 仅支持 ≤1MB 文本文件；超限 / 读取失败统一转错误提示。
 */

import { useCallback } from 'react';
import { useI18n } from '../../i18n';

/** 附件大小上限（1MB） */
export const ATTACH_MAX_BYTES = 1024 * 1024;

/** hook 入参 */
export interface UseDiscussionFilesParams {
  /** 发送附件指令（session attach） */
  sendAttachment: (name: string, content: string) => Promise<void>;
  /** 错误提示 */
  showError: (message: string) => void;
}

/** hook 返回 */
export interface UseDiscussionFilesResult {
  /** 处理一个选择的文件（读文本并上行） */
  handleFile: (file: File) => void;
}

/** 语音讨论附件读取 hook */
export function useDiscussionFiles({ sendAttachment, showError }: UseDiscussionFilesParams): UseDiscussionFilesResult {
  const { t } = useI18n();

  /** 处理一个选择的文件：超限拦截 → 读文本 → 上行 */
  const handleFile = useCallback(
    (file: File): void => {
      if (file.size > ATTACH_MAX_BYTES) {
        showError(t('vc.attachTooLarge'));
        return;
      }
      void (async () => {
        try {
          const content = await file.text();
          await sendAttachment(file.name, content);
        } catch {
          showError(t('vc.attachReadFailed'));
        }
      })();
    },
    [sendAttachment, showError, t],
  );

  return { handleFile };
}
