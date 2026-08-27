// info AI shared 轻量提示封装
// info 通过主题化反馈桥获取 message 实例，跟随局部深浅色主题

import { getAiSharedStatic } from '../../../../providers/useAiSharedStatic';

export const toast = {
  // 错误提示（主题化实例）
  error: (msg: string) => getAiSharedStatic().message.error(msg),
  // 警告提示（主题化实例）
  warning: (msg: string) => getAiSharedStatic().message.warning(msg),
};
