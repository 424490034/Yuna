import express, { type RequestHandler } from 'express';
import { HttpError } from '../core/errors';
import type {
  PluginInstallOptions,
  PluginInstallSource,
} from '../core/plugins/types';
import {
  MAX_PLUGIN_UPLOAD_BYTES,
  PLUGIN_UPLOAD_CONTENT_TYPES,
} from '../core/plugins/sourceUpload';
import { readInstallOptions } from '../core/plugins/routeValidation';
import { readOptionalString } from './validation';

/** 判断是否为请求体过大异常 */
const isPayloadTooLarge = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const record = error as {
    status?: unknown;
    statusCode?: unknown;
    type?: unknown;
  };
  return (
    record.type === 'entity.too.large' ||
    record.status === 413 ||
    record.statusCode === 413
  );
};

/**
 * 读取注册表来源
 * @param value 原始值
 * @returns 注册表来源
 */
const readRegistrySource = (value: unknown): PluginInstallSource => {
  if (typeof value === 'string' && value.trim()) {
    return { type: 'registry', id: value.trim() };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(
      400,
      'PLUGIN_SOURCE_INVALID',
      'registry 必须为对象或插件标识',
    );
  }
  const record = value as Record<string, unknown>;
  const id = readOptionalString(record.id, 'registry.id');
  if (!id) {
    throw new HttpError(
      400,
      'PLUGIN_SOURCE_INVALID',
      'registry.id 必须为非空字符串',
    );
  }
  const version = readOptionalString(record.version, 'registry.version');
  return version
    ? { type: 'registry', id, version }
    : { type: 'registry', id };
};

/**
 * 读取安装来源，三者只能提供其一
 * @param body 请求体
 * @returns 安装来源
 */
export const readInstallSource = (
  body: Record<string, unknown>,
): PluginInstallSource => {
  const sourcePath = readOptionalString(body.sourcePath, 'sourcePath');
  const url = readOptionalString(body.url, 'url');
  const registry =
    body.registry === undefined ? undefined : readRegistrySource(body.registry);
  const provided = [sourcePath, url, registry].filter(
    (item) => item !== undefined,
  );
  if (provided.length === 0) {
    throw new HttpError(
      400,
      'INVALID_BODY',
      'sourcePath、url 或 registry 必须提供其一',
    );
  }
  if (provided.length > 1) {
    throw new HttpError(
      400,
      'PLUGIN_SOURCE_INVALID',
      'sourcePath、url 与 registry 只能提供其一',
    );
  }
  if (sourcePath) {
    return { type: 'path', sourcePath };
  }
  if (url) {
    return { type: 'url', url };
  }
  return registry as PluginInstallSource;
};

/**
 * 读取查询布尔值
 * @param value 原始值
 * @param field 字段名
 * @param fallback 默认值
 * @returns 布尔值
 */
const readQueryBoolean = (
  value: unknown,
  field: string,
  fallback: boolean,
): boolean => {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_PLUGIN_BODY', `${field} 必须为布尔值`);
  }
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }
  throw new HttpError(400, 'INVALID_PLUGIN_BODY', `${field} 必须为布尔值`);
};

/**
 * 读取上传查询中的安装选项
 * @param query 查询参数
 * @returns 安装选项
 */
export const readUploadOptions = (
  query: Record<string, unknown>,
): PluginInstallOptions => {
  const flags: Record<string, unknown> = {
    requireConsent: readQueryBoolean(query.requireConsent, 'requireConsent', false),
    confirm: readQueryBoolean(query.confirm, 'confirm', false),
  };
  if (typeof query.grants === 'string' && query.grants.trim()) {
    try {
      flags.grants = JSON.parse(query.grants) as unknown;
    } catch {
      throw new HttpError(400, 'PLUGIN_SOURCE_INVALID', 'grants 必须为 JSON');
    }
  }
  return readInstallOptions(flags);
};

/**
 * 创建上传请求解析中间件
 * @param maxBytes 大小上限
 * @returns 中间件
 */
export const createUploadParser = (maxBytes: number): RequestHandler => {
  const rawParser = express.raw({
    type: PLUGIN_UPLOAD_CONTENT_TYPES,
    limit: maxBytes,
  });
  return (req, res, next) => {
    if (!req.is(PLUGIN_UPLOAD_CONTENT_TYPES)) {
      next(
        new HttpError(
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          '上传插件包仅支持 zip 或 yunaext 内容类型',
        ),
      );
      return;
    }
    rawParser(req, res, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }
      if (isPayloadTooLarge(error)) {
        next(
          new HttpError(
            413,
            'PLUGIN_UPLOAD_TOO_LARGE',
            `上传插件包超过大小上限 ${maxBytes} 字节`,
          ),
        );
        return;
      }
      next(error);
    });
  };
};

/**
 * 读取上传插件包来源
 * @param query 查询参数
 * @param body 原始请求体
 * @returns 上传来源
 */
export const readUploadSource = (
  query: Record<string, unknown>,
  body: unknown,
): PluginInstallSource => {
  const fileName = readOptionalString(query.filename, 'filename');
  if (!fileName) {
    throw new HttpError(
      400,
      'PLUGIN_UPLOAD_INVALID_NAME',
      'upload 必须提供 filename',
    );
  }
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw new HttpError(400, 'PLUGIN_UPLOAD_EMPTY', '上传插件包为空');
  }
  return { type: 'upload', fileName, content: body };
};

export { MAX_PLUGIN_UPLOAD_BYTES };
