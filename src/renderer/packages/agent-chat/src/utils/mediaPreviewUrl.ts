/**
 * 媒体预览 URL 构造：token 端点 + 本窗口身份。
 * URL 不携带文件绝对路径，token 由主进程按窗口签发并限时有效。
 */

import { getServePort } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 读取本窗口 id（主进程创建窗口时写入 URL query） */
function readYunaWinId(): string {
  try {
    return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
  } catch {
    return '';
  }
}

/** 构造媒体读取 URL（version 仅用于刷新时绕过浏览器缓存） */
export function buildMediaPreviewUrl(token: string, version?: number): string {
  const params = new URLSearchParams({
    token,
    yunaWinId: readYunaWinId(),
  });
  if (version != null) {
    params.set('v', String(version));
  }
  return `http://127.0.0.1:${getServePort()}/api${NodeIPCServerUrl.IdeMediaFile}?${params.toString()}`;
}
