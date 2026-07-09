import { useRequest } from '../../../hooks/useRequest';

// info 剪贴板条目类型
type ClipboardItemType = 'text' | 'image' | 'file';

// info 剪贴板条目状态
type ClipboardStatus = 'active' | 'partial' | 'missing' | 'corrupt';

// info 剪贴板历史条目
type ClipboardItem = {
  // info 条目唯一标识
  id: string;
  // info 条目类型
  type: ClipboardItemType;
  // info 条目内容
  content: string;
  // info 记录时间戳
  timestamp: number;
  // info 描述信息
  description?: string;
  // info 附件路径
  attachmentPath?: string;
  // info 条目状态
  status?: ClipboardStatus;
  // info 元数据JSON
  metaJson?: string;
};

// info 剪贴板历史查询响应
type ClipboardHistoryResponse = {
  // info 历史记录列表
  list: ClipboardItem[];
  // info 记录总数
  total: number;
};

// info 查询剪贴板历史记录
export const useClipboardHistory = () =>
  useRequest<ClipboardHistoryResponse>(
    {
      url: '/clipboard/history',
      method: 'post',
    },
    {
      manual: true,
    },
  );
