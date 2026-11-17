/**
 * 分享上传 RPC
 *
 * 口径：
 * - upload 默认本地，gist 需要显式开启且安全存储中存在令牌；
 * - gist-token-set 只落密文，响应只返回是否成功；
 * - gist-token-status 只返回有无令牌，绝不回显令牌内容。
 */

import path from 'node:path';

import { app, safeStorage } from 'electron';

import type { LogicFuncProps } from '../../router';
import { createShareGistTokenStore } from '../../../aiRuntime/ide/share/shareGistTokenStore';
import { createShareUploadService } from '../../../aiRuntime/ide/share/shareUploadService';
import type {
  ShareGistTokenStore,
  ShareUploadInput,
  ShareUploadResult,
} from '../../../aiRuntime/ide/share/shareUploadTypes';

/** 请求体 */
export interface ShareUploadRpcReq extends ShareUploadInput {
  /** 动作 */
  action?: string;
  /** gist 令牌（仅设置动作使用） */
  token?: string;
}

/** 响应体 */
export interface ShareUploadRpcResp {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 稳定错误码 */
  code?: string;
  /** 上传结论 */
  result?: ShareUploadResult;
  /** 安全存储中是否存在令牌 */
  hasToken?: boolean;
}

/** 路由 props 别名 */
type Props = LogicFuncProps<ShareUploadRpcReq, ShareUploadRpcResp>;

/** 安全存储是否可用 */
function isSafeStorageAvailable(): boolean {
  try {
    return typeof safeStorage !== 'undefined' && safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

/** 创建默认令牌存储 */
function createTokenStore(): ShareGistTokenStore {
  return createShareGistTokenStore({
    filePath: path.join(app.getPath('userData'), 'yuna-shares', 'gist-token.bin'),
    crypto: {
      isAvailable: isSafeStorageAvailable,
      encrypt: (plain) => safeStorage.encryptString(plain).toString('base64'),
      decrypt: (cipher) => safeStorage.decryptString(Buffer.from(cipher, 'base64')),
    },
  });
}

/**
 * 处理分享上传 RPC
 *
 * @param body 请求体
 * @param tokenStore 令牌存储
 * @returns 响应体
 */
export async function handleShareUploadRpc(
  body: ShareUploadRpcReq,
  tokenStore: ShareGistTokenStore,
): Promise<ShareUploadRpcResp> {
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  try {
    if (action === 'upload') {
      const service = createShareUploadService({
        dataDirectory: app.getPath('userData'),
        readGistToken: () => tokenStore.read(),
      });
      const result = await service.upload(body);
      return { ok: result.ok, result, ...(result.error ? { error: result.error } : {}), ...(result.code ? { code: result.code } : {}) };
    }
    if (action === 'gist-token-set') {
      await tokenStore.write(typeof body.token === 'string' ? body.token : '');
      return { ok: true, hasToken: true };
    }
    if (action === 'gist-token-clear') {
      await tokenStore.clear();
      return { ok: true, hasToken: false };
    }
    if (action === 'gist-token-status') {
      return { ok: true, hasToken: (await tokenStore.read()) !== undefined };
    }
    return { ok: false, error: `未知动作：${action || '(empty)'}` };
  } catch (error) {
    const message = error instanceof Error ? error.message : '分享上传失败';
    return { ok: false, error: message };
  }
}

/** /ide/share-upload/rpc：分享密封包上传与 gist 令牌管理 */
export default async function (props: Props): Promise<ShareUploadRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as ShareUploadRpcReq;
  return handleShareUploadRpc(body, createTokenStore());
}
