/**
 * pluginClientEndpointCore — 插件客户端分发端点的纯辅助（无 IO）。
 *
 * 承载内容 ETag、If-None-Match 多值/弱标签匹配等纯函数，供 file/combo/asset
 * 端点共享，避免各端点各写一套协商语义。
 */
import { createHash } from 'node:crypto';

/**
 * 由内容戳生成 ETag
 *
 * @param stamp 文件或组合内容戳
 * @returns 带双引号的 ETag
 */
export function buildPluginClientContentEtag(stamp: string): string {
  const hash = createHash('sha1')
    .update('plugin-client-content')
    .update('\0')
    .update(stamp)
    .digest('hex')
    .slice(0, 16);
  return `"${hash}"`;
}

/**
 * 归一单个 ETag 值（去空白并剥离弱校验前缀 W/）
 *
 * @param value 原始 ETag 片段
 * @returns 归一后的 ETag
 */
function normalizeEtagValue(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith('W/') ? trimmed.slice(2).trim() : trimmed;
}

/**
 * 判定 If-None-Match 是否命中当前 ETag
 *
 * 支持逗号分隔多值、弱标签（W/"..."）与通配符 *。
 *
 * @param header 请求 If-None-Match 头
 * @param etag 当前响应 ETag
 * @returns 命中为 true
 */
export function matchesIfNoneMatch(header: unknown, etag: string): boolean {
  if (typeof header !== 'string' || !header.trim() || !etag) {
    return false;
  }
  const target = normalizeEtagValue(etag);
  return header.split(',').some((part) => {
    const value = part.trim();
    if (!value) {
      return false;
    }
    if (value === '*') {
      return true;
    }
    return normalizeEtagValue(value) === target;
  });
}
