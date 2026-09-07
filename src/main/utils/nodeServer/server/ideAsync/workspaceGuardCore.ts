/**
 * 工作区 RPC 防护纯函数（listDir 截断判定 / readFile 大小与二进制检测）
 * 不依赖 Electron 与 Node IO，便于单测复用
 */

/** 单目录列出条目上限（超过则截断，前端尾部显示占位提示行） */
export const DIR_LIST_MAX_ENTRIES = 500;

/** 编辑器读取文件字节上限（2MB），超过拒绝全量读入渲染层 */
export const EDITOR_READ_MAX_BYTES = 2 * 1024 * 1024;

/** 二进制粗检窗口字节数（仅读文件头部判定） */
const BINARY_SNIFF_BYTES = 8192;

/** 判断 Buffer 头部是否含 NUL 字节（含即视为二进制文件） */
export function isLikelyBinaryBuffer(buf: Buffer): boolean {
  return buf.subarray(0, BINARY_SNIFF_BYTES).includes(0);
}

/** 截断列表到上限并返回切片、是否截断与总数（供 listDir 返回形状使用） */
export function truncateWithTotal<T>(
  items: readonly T[],
  limit: number
): { items: T[]; truncated: boolean; total: number } {
  const total = items.length;
  return {
    items: total > limit ? items.slice(0, limit) : [...items],
    truncated: total > limit,
    total,
  };
}
