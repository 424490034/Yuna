import path from 'node:path';
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { getAllCommonRootPaths } from '../../commonFiles/utils';
import {
  findOutputConflict,
  normalizeOutputFilename,
} from '../../../../aria2/task/urlPreflightHeaders';
import { probeUrl } from '../../../../aria2/task/urlPreflight';
import type { UrlPreflightResult } from '../../../../aria2/task/urlPreflightTypes';

/** 下载目录最大长度 */
const MAX_DIRECTORY_LENGTH = 2048;

/** 直链预检请求参数 */
export interface UrlPreflightRequest {
  /** 原始下载地址 */
  url: string;
  /** 目标保存目录 */
  dir?: string;
  /** 用户指定的最终文件名 */
  filename?: string;
}

type UrlPreflightProps = LogicFuncProps<UrlPreflightRequest, UrlPreflightResult>;

/** 目录解析结果 */
interface DirectoryResolution {
  /** 已校验目录 */
  directory?: string;
  /** 错误码 */
  errorCode?: string;
  /** 错误说明 */
  errorMessage?: string;
}

/**
 * 读取配置中的默认下载目录
 * @returns 默认目录
 */
const readConfiguredDirectory = (): string => {
  const value = Aria2Application.configManager?.getSystemConfig('dir');
  return typeof value === 'string' ? value.trim() : '';
};

/**
 * 判断路径是否位于目录内
 * @param parent 父目录
 * @param child 子路径
 * @returns 是否在目录内
 */
const isPathInside = (parent: string, child: string): boolean => {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

/**
 * 解析允许写入的目录白名单
 * 复用常用目录根并补充当前下载目录
 * @returns 允许目录列表
 */
const resolveAllowedRoots = (): string[] => {
  const roots = [...getAllCommonRootPaths()];
  const configured = readConfiguredDirectory();
  if (configured) {
    roots.push(configured);
  }
  return [...new Set(roots.filter(Boolean).map((root) => path.resolve(root)))];
};

/**
 * 校验并解析预检目录
 * @param requested 请求目录
 * @returns 目录解析结果
 */
const resolvePreflightDirectory = (
  requested?: string,
): DirectoryResolution => {
  const value = (requested ?? '').trim() || readConfiguredDirectory();
  if (!value) {
    return {
      errorCode: 'DIRECTORY_REQUIRED',
      errorMessage: '目标目录不能为空',
    };
  }
  if (value.length > MAX_DIRECTORY_LENGTH || value.includes('\0')) {
    return {
      errorCode: 'DIRECTORY_INVALID',
      errorMessage: '目标目录不合法',
    };
  }
  if (!path.isAbsolute(value)) {
    return {
      errorCode: 'DIRECTORY_NOT_ABSOLUTE',
      errorMessage: '目标目录必须为绝对路径',
    };
  }
  const resolved = path.resolve(value);
  const allowed = resolveAllowedRoots().some((root) =>
    isPathInside(root, resolved),
  );
  if (!allowed) {
    return {
      errorCode: 'DIRECTORY_NOT_ALLOWED',
      errorMessage: '目标目录不在允许范围内',
    };
  }
  return { directory: resolved };
};

/**
 * 预检直链元信息与目标文件冲突
 * 网络失败只标注未知，不阻断任务添加
 * @param props 路由参数
 * @returns 预检结果
 */
export default async function preflightUrl({
  requestBody,
}: UrlPreflightProps): Promise<UrlPreflightResult> {
  const body = requestBody.body ?? ({} as UrlPreflightRequest);
  const url = typeof body.url === 'string' ? body.url.trim() : '';
  const userFilename =
    typeof body.filename === 'string' ? body.filename.trim() : '';
  const probe = await probeUrl(url, { timeoutMs: 8_000, maxRedirects: 5 });
  const finalFilename = userFilename
    ? normalizeOutputFilename(userFilename)
    : normalizeOutputFilename(probe.sourceFilename);
  const directory = resolvePreflightDirectory(body.dir);
  const conflict = directory.directory
    ? await findOutputConflict(directory.directory, finalFilename)
    : null;
  const directoryError: {
    errorCode?: string;
    errorMessage?: string;
  } =
    probe.status === 'ok' && directory.errorCode
      ? { errorCode: directory.errorCode, errorMessage: directory.errorMessage }
      : {};
  return {
    url,
    status: probe.status,
    method: probe.method,
    finalUrl: probe.finalUrl || url,
    contentLength: probe.contentLength,
    contentType: probe.contentType,
    sourceFilename: probe.sourceFilename,
    finalFilename,
    conflict,
    errorCode: probe.errorCode ?? directoryError.errorCode,
    errorMessage: probe.errorMessage ?? directoryError.errorMessage,
  };
}
