import {
  ClipboardManager,
  ClipboardItem,
} from '../../../clipboard/ClipboardManager';

export type GetClipboardHistoryResponse = {
  list: ClipboardItem[];
  total: number;
};

/**
 * 获取剪贴板历史记录
 */
export default async function getClipboardHistory(): Promise<GetClipboardHistoryResponse> {
  const list = await ClipboardManager.getInstance().getHistory();
  return {
    list,
    total: list.length,
  };
}
