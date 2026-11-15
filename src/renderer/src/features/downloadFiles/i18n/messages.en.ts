import { messagesZhCN } from './messages.zh-CN';

/** 下载中心英文文案字典：键即英文源文案 */
export const messagesEn: Record<string, string> = Object.fromEntries(
  Object.keys(messagesZhCN).map((key) => [key, key]),
);
