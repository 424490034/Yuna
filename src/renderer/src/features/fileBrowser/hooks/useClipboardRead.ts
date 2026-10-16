/**
 * 文件共享浏览器 — 远端剪贴板读取 Hook
 * 读取远端剪贴板并写入本地剪贴板，失败时降级为弹窗手动复制
 */
import React, { useCallback, useRef, useState } from 'react';
import { message } from 'antd';
import { useReadClipboard } from '../apis/fileShare';

/**
 * useClipboardRead 返回类型
 */
interface UseClipboardReadResult {
  /** 降级弹窗展示的文本 */
  clipboardReadContent: string;
  /** 降级弹窗开关 */
  clipboardReadModalVisible: boolean;
  /** 只读文本框引用（用于手动选中） */
  clipboardTextRef: React.RefObject<HTMLTextAreaElement | null>;
  /** 读取远端剪贴板 */
  handleReadClipboard: () => Promise<void>;
  /** 弹窗中手动复制 */
  handleCopyFromModal: () => Promise<void>;
  /** 关闭降级弹窗 */
  handleCloseClipboardReadModal: () => void;
}

/**
 * 远端剪贴板读取与本地写入降级 Hook
 */
export const useClipboardRead = (): UseClipboardReadResult => {
  /** 剪贴板读取 API */
  const [, readClipboard] = useReadClipboard();

  /** 剪贴板回退写入状态 */
  const [clipboardReadContent, setClipboardReadContent] = useState('');
  const [clipboardReadModalVisible, setClipboardReadModalVisible] =
    useState(false);
  const clipboardTextRef = useRef<HTMLTextAreaElement>(null);

  /**
   * 将文本写入本地剪贴板（支持 HTTPS/localhost 和 HTTP 降级）
   * @returns 是否写入成功
   */
  const writeToLocalClipboard = useCallback(
    async (text: string): Promise<boolean> => {
      // 方案一：navigator.clipboard.writeText（HTTPS/localhost 环境）
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch {
        // 降级到方案二
      }

      // 方案二：document.execCommand('copy')（HTTP 环境降级）
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '-9999px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const success = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (success) return true;
      } catch {
        // 降级到方案三
      }

      return false;
    },
    [],
  );

  /** 读取远端剪贴板 */
  const handleReadClipboard = useCallback(async () => {
    try {
      const result = await readClipboard();
      const clipboardData = result.data;

      if (clipboardData?.type === 'text' && clipboardData.data) {
        const success = await writeToLocalClipboard(clipboardData.data);

        if (success) {
          message.success('已读取远端剪贴板内容');
        } else {
          // 方案三：显示内容到模态框，让用户手动复制
          setClipboardReadContent(clipboardData.data);
          setClipboardReadModalVisible(true);
        }
      }
    } catch {
      message.error('读取远端剪贴板失败');
    }
  }, [readClipboard, writeToLocalClipboard]);

  /** 在模态框中手动复制文本 */
  const handleCopyFromModal = useCallback(async () => {
    try {
      const success = await writeToLocalClipboard(clipboardReadContent);
      if (success) {
        message.success('已复制到剪贴板');
        setClipboardReadModalVisible(false);
        setClipboardReadContent('');
      } else {
        // 手动选中 textarea 中的文本
        clipboardTextRef.current?.select();
        message.info('请按 Ctrl+C 手动复制');
      }
    } catch {
      message.error('复制失败，请手动选中文本复制');
    }
  }, [clipboardReadContent, writeToLocalClipboard]);

  /** 关闭剪贴板读取模态框 */
  const handleCloseClipboardReadModal = useCallback(() => {
    setClipboardReadModalVisible(false);
    setClipboardReadContent('');
  }, []);

  return {
    clipboardReadContent,
    clipboardReadModalVisible,
    clipboardTextRef,
    handleReadClipboard,
    handleCopyFromModal,
    handleCloseClipboardReadModal,
  };
};
