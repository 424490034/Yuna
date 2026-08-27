// info 消息导出 hook - 将 ExportService 纯函数与 nodeServer API 连接
import { useCallback, useMemo } from 'react';
// info 主题化反馈实例（message 跟随局部主题）
import { getAiSharedStatic } from '../../providers/useAiSharedStatic';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { useRequest } from '../../../../../hooks/useRequest';
import type { MessageExportView } from '../utils/messageSelection';
import {
  messageToMarkdown,
  messagesToMarkdown,
  getMessageTitle,
  removeSpecialCharactersForFileName,
  getExportState,
  setExportingState,
} from '../utils/exportService';

// info 文件保存 API 请求体
interface FileSaveRequestBody {
  // info 文件内容
  content: string;
  // info 默认文件名
  defaultFileName?: string;
  // info 文件类型过滤器
  filters?: Array<{ name: string; extensions: string[] }>;
}

// info 文件保存 API 响应
interface FileSaveResponse {
  // info 是否成功
  success: boolean;
  // info 保存路径
  savedPath?: string;
  // info 错误信息
  error?: string;
}

// info Markdown 文件过滤器
const MARKDOWN_FILTERS: Array<{ name: string; extensions: string[] }> = [
  { name: 'Markdown', extensions: ['md'] },
  { name: 'All Files', extensions: ['*'] },
];

/**
 * useMessageExport - 消息导出 hook。
 *
 * 基于 useRequest 调用 nodeServer FileSaveAs 接口，
 * 提供：
 *   - exportMessageAsMarkdown - 导出单条消息为 Markdown 文件
 *   - exportMessagesAsMarkdown - 导出多条消息为 Markdown 文件
 */
export function useMessageExport() {
  // info 使用 useRequest 手动触发文件保存请求
  const [, saveFile] = useRequest<FileSaveResponse, FileSaveRequestBody>(
    {
      url: NodeIPCServerUrl.FileSaveAs,
      method: 'post',
    },
    { manual: true },
  );

  // info 导出单条消息为 Markdown
  const exportMessageAsMarkdown = useCallback(
    async (
      msg: MessageExportView,
      options?: { includeReasoning?: boolean },
    ): Promise<void> => {
      // info 互斥锁检查
      if (getExportState()) {
        getAiSharedStatic().message.warning('正在导出中，请稍候');
        return;
      }
      setExportingState(true);
      try {
        const title = getMessageTitle(msg);
        const fileName = removeSpecialCharactersForFileName(title) + '.md';
        const markdown = messageToMarkdown(msg, options);

        // info 调用 nodeServer 文件保存接口
        const response = await saveFile({
          data: {
            content: markdown,
            defaultFileName: fileName,
            filters: MARKDOWN_FILTERS,
          },
        });

        const result = response?.data;
        if (result?.success) {
          getAiSharedStatic().message.success('导出成功');
        } else if (result?.error) {
          getAiSharedStatic().message.error(`导出失败: ${result.error}`);
        }
        // info 用户取消保存时 success 为 false 但无 error，不提示
      } catch (error) {
        getAiSharedStatic().message.error(`导出失败: ${(error as Error).message}`);
      } finally {
        setExportingState(false);
      }
    },
    [saveFile],
  );

  // info 导出多条消息为 Markdown
  const exportMessagesAsMarkdown = useCallback(
    async (
      msgs: MessageExportView[],
      options?: { includeReasoning?: boolean },
    ): Promise<void> => {
      if (getExportState()) {
        getAiSharedStatic().message.warning('正在导出中，请稍候');
        return;
      }
      if (msgs.length === 0) {
        getAiSharedStatic().message.warning('没有可导出的消息');
        return;
      }
      setExportingState(true);
      try {
        const firstMsg = msgs[0];
        const title = getMessageTitle(firstMsg);
        const fileName = removeSpecialCharactersForFileName(title) + '.md';
        const markdown = messagesToMarkdown(msgs, options);

        const response = await saveFile({
          data: {
            content: markdown,
            defaultFileName: fileName,
            filters: MARKDOWN_FILTERS,
          },
        });

        const result = response?.data;
        if (result?.success) {
          getAiSharedStatic().message.success('导出成功');
        } else if (result?.error) {
          getAiSharedStatic().message.error(`导出失败: ${result.error}`);
        }
      } catch (error) {
        getAiSharedStatic().message.error(`导出失败: ${(error as Error).message}`);
      } finally {
        setExportingState(false);
      }
    },
    [saveFile],
  );

  return useMemo(
    () => ({ exportMessageAsMarkdown, exportMessagesAsMarkdown }),
    [exportMessageAsMarkdown, exportMessagesAsMarkdown],
  );
}
