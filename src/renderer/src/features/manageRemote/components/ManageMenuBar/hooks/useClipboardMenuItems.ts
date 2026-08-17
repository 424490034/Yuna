import { useEffect, useMemo, useRef } from 'react';
import { useClipboardHistory } from '../../../apis/clipboard';
import type { MacMenuItem } from '../../../consts/contextMenu';

// info 剪贴板条目标签最大长度
const CLIPBOARD_LABEL_MAX_LENGTH = 30;

// info 截断文本，超长部分用省略号替代
const truncateText = (text: string): string => {
  if (text.length <= CLIPBOARD_LABEL_MAX_LENGTH) return text;
  return `${text.slice(0, CLIPBOARD_LABEL_MAX_LENGTH)}…`;
};

// info 获取剪贴板条目的展示标签
const getClipboardLabel = (
  item: {
    type: string;
    content: string;
    description?: string;
  },
): string => {
  if (item.description) return truncateText(item.description);
  if (item.type === 'image') return '图片';
  if (item.type === 'file') return truncateText(item.content);
  return truncateText(item.content);
};

// info 剪贴板菜单项钩子，通过 manage-api HTTP 获取剪贴板历史
// info visible 参数控制：当菜单弹层打开时自动刷新最新数据
export const useClipboardMenuItems = (visible: boolean): MacMenuItem[] => {
  // info 剪贴板历史请求
  const [{ data }, run] = useClipboardHistory();
  // info 用 ref 稳定持有 run：useRequest 每次请求完成后重建引用，
  // info 直接依赖 run 会让 effect 每次请求后重跑，形成剪贴板历史请求死循环
  const runRef = useRef(run);
  runRef.current = run;

  // info 组件挂载时获取剪贴板历史
  useEffect(() => {
    runRef.current();
  }, []);

  // info 菜单弹层打开时刷新，确保展示最新剪贴板内容
  useEffect(() => {
    if (visible) {
      runRef.current();
    }
  }, [visible]);

  // info 将剪贴板历史转换为菜单项列表
  return useMemo<MacMenuItem[]>(() => {
    const list = data?.list;
    if (!list || list.length === 0) {
      return [{ label: '暂无剪贴板记录', disabled: true }];
    }

    // info 限制最多展示 10 条记录
    const items = list.slice(0, 10);

    // info 构建菜单项：标题分隔线 + 剪贴板条目
    const menuItems: MacMenuItem[] = [
      { label: '剪贴板历史', type: 'hr' },
      ...items.map((item) => ({
        label: getClipboardLabel(item),
        key: `clipboard-${item.id}`,
        disabled: item.status === 'missing' || item.status === 'corrupt',
      })),
    ];

    return menuItems;
  }, [data?.list]);
};
