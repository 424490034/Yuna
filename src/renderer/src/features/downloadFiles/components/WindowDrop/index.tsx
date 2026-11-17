import { t } from '../../i18n';
import React, { useCallback, useEffect } from 'react';
import { useMessage } from '../../../../hooks/useMessage';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { interpretTaskInput } from '../AddTaskDialog/inputParsers';
import type { TorrentPrefillPayload } from '../AddTaskDialog/types';

/** 判断文件是否为种子文件 */
export const isTorrentFile = (file: File): boolean =>
  file.name.toLowerCase().endsWith('.torrent');

/** 读取文件为 Base64 文本 */
export const readFileBase64 = (file: File): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.replace(/^data:[^;]+;base64,/, ''));
    };
    reader.onerror = () => reject(new Error(t('Failed to read file')));
    reader.readAsDataURL(file);
  });

/** 判断拖拽内容是否包含文件 */
const hasFiles = (event: DragEvent): boolean =>
  Array.from(event.dataTransfer?.types ?? []).includes('Files');

/**
 * 下载中心全窗口拖放入口
 * 支持直接拖入 .torrent 文件或下载链接，即使新建任务弹窗未打开
 */
export const WindowDropIngress: React.FC = () => {
  const message = useMessage();
  const {
    addTaskOpen,
    enqueueTorrents,
    openAddTaskWithPrefill,
  } = useDownloadCenterNav();

  /** 处理拖入文件或链接 */
  const handleDrop = useCallback(
    async (event: DragEvent) => {
      if (addTaskOpen) {
        return;
      }
      const files = Array.from(event.dataTransfer?.files ?? []);
      const torrentFiles = files.filter(isTorrentFile);
      if (torrentFiles.length > 0) {
        event.preventDefault();
        const payloads: TorrentPrefillPayload[] = [];
        for (const file of torrentFiles) {
          try {
            payloads.push({
              name: file.name,
              base64: await readFileBase64(file),
            });
          } catch (error) {
            message.error(
              t('{0}: {1}', {
                '0': file.name,
                '1': (error as Error).message || t('Read failed'),
              }),
            );
          }
        }
        enqueueTorrents(payloads);
        return;
      }
      const text = event.dataTransfer?.getData('text/plain').trim() ?? '';
      if (!text) {
        return;
      }
      const result = interpretTaskInput(text);
      if (result?.rejected) {
        message.warning(result.userNotice?.message ?? t('Unsupported link'));
        return;
      }
      if (!result?.urls?.length) {
        return;
      }
      event.preventDefault();
      openAddTaskWithPrefill({ url: result.urls.join('\n') });
    },
    [addTaskOpen, enqueueTorrents, message, openAddTaskWithPrefill],
  );

  /** 阻止文件拖入时浏览器直接打开文件 */
  const handleDragOver = useCallback((event: DragEvent) => {
    if (!hasFiles(event)) {
      return;
    }
    event.preventDefault();
  }, []);

  useEffect(() => {
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, [handleDragOver, handleDrop]);

  return null;
};
