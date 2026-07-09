import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';

/** 共享文件 URL 有效期 */
const SHARED_FILE_URL_TTL_MS = 24 * 60 * 60 * 1000;

/** 共享文件签名密钥 */
const SHARED_FILE_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

/** 共享文件安全路径 */
export type SafeSharedFilePath = {
  shareRootPath: string;
  targetPath: string;
  relativePath: string;
};

/** 判断路径是否在共享根目录内 */
const isPathInsideRoot = (rootPath: string, targetPath: string) => {
  const relativePath = path.relative(rootPath, targetPath);

  return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
};

/** 获取已存在路径的真实路径 */
const getRealExistingPath = (targetPath: string) => fs.realpathSync.native(targetPath);

/** 生成共享文件签名内容 */
const buildSharedFileSignaturePayload = (shareFolderId: number, filePath: string, expiresAt: number) => `${shareFolderId}:${filePath}:${expiresAt}`;

/** 生成共享文件签名 */
const signSharedFileUrl = (shareFolderId: number, filePath: string, expiresAt: number) => crypto
  .createHmac('sha256', SHARED_FILE_SIGNING_SECRET)
  .update(buildSharedFileSignaturePayload(shareFolderId, filePath, expiresAt))
  .digest('hex');

/** 生成共享文件下载路径 */
export const buildSharedFileDownloadPath = (shareFolderId: number, filePath: string) => {
  const expiresAt = Date.now() + SHARED_FILE_URL_TTL_MS;
  const signature = signSharedFileUrl(shareFolderId, filePath, expiresAt);
  const query = new URLSearchParams({
    shareFolderId: String(shareFolderId),
    path: filePath,
    sig: signature,
    exp: String(expiresAt),
  });

  return `/public-api${PublicNodeIPCServerUrl.DLNARemoteSharedFileDownload}?${query.toString()}`;
};

/** 校验共享文件下载签名 */
export const verifySharedFileDownloadSignature = (shareFolderId: number, filePath: string, sig?: string, exp?: string) => {
  const expiresAt = Number(exp);
  if (!shareFolderId || !filePath || !sig || Number.isNaN(expiresAt) || expiresAt < Date.now()) {
    return false;
  }

  const expected = signSharedFileUrl(shareFolderId, filePath, expiresAt);
  const expectedBuffer = Buffer.from(expected);
  const sigBuffer = Buffer.from(sig);

  if (expectedBuffer.length !== sigBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, sigBuffer);
};

/** 校验共享路径并返回真实路径 */
export const resolveSafeSharedPath = (sharePath: string, relativeInput = ''): SafeSharedFilePath => {
  const shareRootPath = getRealExistingPath(path.resolve(sharePath));
  const targetPath = path.resolve(shareRootPath, relativeInput);
  const targetRealPath = getRealExistingPath(targetPath);

  if (!isPathInsideRoot(shareRootPath, targetRealPath)) {
    throw new Error('INVALID_PATH');
  }

  return {
    shareRootPath,
    targetPath: targetRealPath,
    relativePath: path.relative(shareRootPath, targetRealPath).replace(/\\/g, '/'),
  };
};

/** 校验共享目录项真实路径 */
export const resolveSafeSharedEntryPath = (shareRootPath: string, parentPath: string, entryName: string): SafeSharedFilePath => {
  const targetPath = path.join(parentPath, entryName);
  const targetRealPath = getRealExistingPath(targetPath);

  if (!isPathInsideRoot(shareRootPath, targetRealPath)) {
    throw new Error('INVALID_PATH');
  }

  return {
    shareRootPath,
    targetPath: targetRealPath,
    relativePath: path.relative(shareRootPath, targetRealPath).replace(/\\/g, '/'),
  };
};
