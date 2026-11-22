import { shell } from 'electron';
import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';

/** 打开外部链接请求 */
export interface OpenExternalLinkRequest {
  /** 链接地址 */
  url: string;
}

/** 打开外部链接响应 */
export interface OpenExternalLinkResponse {
  /** 实际打开的链接 */
  url: string;
  /** 是否已交给系统打开 */
  opened: boolean;
  /** 失败原因 */
  error?: string;
}

/** 允许的链接协议 */
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

type OpenExternalLinkProps = LogicFuncProps<
  OpenExternalLinkRequest,
  OpenExternalLinkResponse
>;

/**
 * 使用系统默认浏览器打开外部链接
 * 仅允许 HTTP/HTTPS，拒绝本地文件与自定义协议
 */
export default async function openExternalLink({
  requestBody,
}: OpenExternalLinkProps): Promise<OpenExternalLinkResponse> {
  const rawUrl = requestBody.body.url;
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('链接不能为空');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('链接格式无效');
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error('仅支持 HTTP/HTTPS 链接');
  }

  const url = parsed.toString();
  try {
    await shell.openExternal(url);
    return { url, opened: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    aria2Logger.warn('[Aria2-Server] 打开外部链接失败:', message);
    return { url, opened: false, error: message };
  }
}
