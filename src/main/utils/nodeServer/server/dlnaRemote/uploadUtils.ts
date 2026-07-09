import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import { StoreStorageKey } from '../../../../consts';
import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';
import { store } from '../../store/basicsModel';
import { DLNAUploadConfigStore } from '../../store/dlna/uploadConfig';
import { DLNARemoteUploadRecord, DefaultDLNAUploadConfig } from '../../types';
import { dlnaManager } from '../../../dlna';

const MEDIA_URL_TTL_MS = 24 * 60 * 60 * 1000;

const SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

export type DLNARemoteUploadRecordClient = Omit<DLNARemoteUploadRecord, 'absolutePath'>;

const getDLNARemoteServerPort = () => {
  const portUnknown = store.get(StoreStorageKey.LocalServePort) as unknown;

  if (typeof portUnknown === 'number' && portUnknown > 0) {
    return portUnknown;
  }

  return (process.env.NODE_ENV ?? 'production').toLowerCase() === 'development'
    ? 13114
    : 14520;
};

export const getDLNARemoteServerBaseUrl = () => {
  return `http://${dlnaManager.getServerIP()}:${getDLNARemoteServerPort()}`;
};

export const getDLNARemoteUploadRootDir = () => {
  const config = DLNAUploadConfigStore.query();
  return path.resolve(config.uploadDir ?? path.join(app.getPath('downloads'), 'yuanShareFile'));
};

export const ensureDLNARemoteUploadRootDir = () => {
  const uploadRootDir = getDLNARemoteUploadRootDir();
  fs.mkdirSync(uploadRootDir, { recursive: true });
  return uploadRootDir;
};

export const normalizeDLNARemoteFileName = (name: string) => {
  const baseName = path.basename(name).replace(/[\\/\0]/g, '_').trim();
  const cleaned = baseName.replace(/\s+/g, ' ').trim();
  return cleaned || 'file';
};

export const buildDLNARemoteStoredName = (originalName: string) => {
  const safeName = normalizeDLNARemoteFileName(originalName);
  return `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeName}`;
};

export const buildDLNARemoteMediaUrl = (storedName: string) => {
  const expiresAt = Date.now() + MEDIA_URL_TTL_MS;
  const signature = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${storedName}:${expiresAt}`)
    .digest('hex');

  return {
    mediaUrl: `/public-api${PublicNodeIPCServerUrl.DLNARemoteMedia.replace(':storedName', encodeURIComponent(storedName))}?sig=${signature}&exp=${expiresAt}`,
    mediaUrlExpiresAt: expiresAt,
  };
};

export const buildDLNARemoteMediaAbsoluteUrl = (mediaUrl: string) => {
  return `${getDLNARemoteServerBaseUrl()}${mediaUrl}`;
};

export const verifyDLNARemoteMediaUrl = (storedName: string, sig?: string, exp?: string) => {
  const expiresAt = Number(exp);
  if (!storedName || !sig || Number.isNaN(expiresAt) || expiresAt < Date.now()) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${storedName}:${expiresAt}`)
    .digest('hex');

  const expectedBuffer = Buffer.from(expected);
  const sigBuffer = Buffer.from(sig);

  if (expectedBuffer.length !== sigBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, sigBuffer);
};

export const isPathInsideDLNARemoteUploadRoot = (targetPath: string, rootPath: string) => {
  const resolvedTargetPath = path.resolve(targetPath);
  const resolvedRootPath = path.resolve(rootPath);
  const relativePath = path.relative(resolvedRootPath, resolvedTargetPath);

  return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
};

export const ensureDLNARemoteUploadRecordMediaUrl = (
  record: DLNARemoteUploadRecord,
): DLNARemoteUploadRecord => {
  if (record.mediaUrlExpiresAt > Date.now()) {
    return record;
  }

  const mediaUrlPayload = buildDLNARemoteMediaUrl(record.storedName);

  return {
    ...record,
    mediaUrl: mediaUrlPayload.mediaUrl,
    mediaUrlExpiresAt: mediaUrlPayload.mediaUrlExpiresAt,
  };
};

export const toDLNARemoteUploadRecordClient = (
  record: DLNARemoteUploadRecord,
): DLNARemoteUploadRecordClient => {
  const { absolutePath: _absolutePath, ...clientRecord } = record;
  return clientRecord;
};

export const buildDLNARemoteUploadRecord = (
  params: Pick<DLNARemoteUploadRecord, 'id' | 'originalName' | 'storedName' | 'absolutePath' | 'size' | 'mimeType'>,
): DLNARemoteUploadRecord => {
  const mediaUrlPayload = buildDLNARemoteMediaUrl(params.storedName);

  return {
    ...params,
    mediaUrl: mediaUrlPayload.mediaUrl,
    mediaUrlExpiresAt: mediaUrlPayload.mediaUrlExpiresAt,
    uploadedAt: Date.now(),
  };
};

export const getDLNARemoteUploadMaxFileSizeMB = () => {
  const config = DLNAUploadConfigStore.query();
  return config.maxFileSizeMB ?? DefaultDLNAUploadConfig.maxFileSizeMB ?? 3000;
};
