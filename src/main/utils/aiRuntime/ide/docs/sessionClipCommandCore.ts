/**
 * 会话片段命令解析
 *
 * 口径：
 * - `/share` 创建片段，`/share seal [口令]` 创建加密包；
 * - `/share <片段定位地址>` 读取已创建片段；
 * - 其余参数按创建处理，保持既有习惯用法。
 */

import { parseClipLocator } from './sessionClipCore';

/** 命令类别 */
export type SessionClipCommand =
  | { kind: 'create' }
  | { kind: 'seal'; passphrase?: string }
  | { kind: 'read'; id: string };

/** 命令前缀 */
const SHARE_COMMAND_PATTERN = /^\/(?:share|分享)(?:\s+([\s\S]*))?$/i;

/**
 * 解析 /share 命令
 *
 * @param text 用户输入
 * @returns 命令；非 /share 返回 null
 */
export function parseSessionClipCommand(text: string): SessionClipCommand | null {
  const matched = SHARE_COMMAND_PATTERN.exec(text.trim());
  if (!matched) {
    return null;
  }
  const argument = (matched[1] ?? '').trim();
  if (!argument) {
    return { kind: 'create' };
  }
  const seal = /^seal(?:\s+([\s\S]+))?$/i.exec(argument);
  if (seal) {
    const passphrase = seal[1]?.trim();
    return passphrase ? { kind: 'seal', passphrase } : { kind: 'seal' };
  }
  const id = parseClipLocator(argument);
  if (id) {
    return { kind: 'read', id };
  }
  return { kind: 'create' };
}
