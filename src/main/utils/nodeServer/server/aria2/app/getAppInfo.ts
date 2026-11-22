import { app } from 'electron';
import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import {
  readPackageMetadata,
  type PackageMetadata,
} from './packageMetadata';
import { resolveAppPaths, type AppPaths } from './appPaths';

/** 应用信息响应 */
export interface AppInfoResponse {
  /** 应用名称 */
  name: string;
  /** 应用版本 */
  version: string;
  /** 发布通道 */
  channel: string;
  /** 构建提交，未知时为空 */
  commit: string | null;
  /** 许可证 */
  license: string | null;
  /** 资源链接 */
  links: {
    /** 项目主页 */
    homepage: string | null;
    /** 代码仓库 */
    repository: string | null;
    /** Issue 地址 */
    issues: string | null;
  };
  /** 文件路径 */
  paths: AppPaths;
}

type GetAppInfoProps = LogicFuncProps<Record<string, never>, AppInfoResponse>;

/** 读取构建提交 */
const readBuildCommit = (): string | null => {
  const commit = process.env.YUNA_BUILD_COMMIT?.trim();
  return commit ? commit : null;
};

/** 空字符串转 null */
const emptyToNull = (value: string): string | null => value || null;

/** 从包元信息构建链接 */
const buildLinks = (
  metadata: PackageMetadata,
): AppInfoResponse['links'] => ({
  homepage: emptyToNull(metadata.homepage),
  repository: emptyToNull(metadata.repository),
  issues: emptyToNull(metadata.issues),
});

/**
 * 读取应用信息
 * 版本、许可证与资源链接均来自运行时应用元数据
 */
export default async function getAppInfo(
  _props: GetAppInfoProps,
): Promise<AppInfoResponse> {
  const metadata = readPackageMetadata();
  const channel = String(
    Aria2Application.configManager?.getUserConfig('update-channel', 'latest') ??
      'latest',
  );

  aria2Logger.info('[Aria2-Server] 读取应用信息');

  const logPath = Aria2Application.context?.get('log-path');

  return {
    name: app.getName(),
    version: app.getVersion(),
    channel: channel || 'latest',
    commit: readBuildCommit(),
    license: emptyToNull(metadata.license),
    links: buildLinks(metadata),
    paths: resolveAppPaths(
      typeof logPath === 'string' ? logPath : undefined,
    ),
  };
}
