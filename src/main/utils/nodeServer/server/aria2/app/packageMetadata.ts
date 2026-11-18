import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

/** 应用包元信息 */
export interface PackageMetadata {
  /** 许可证 */
  license: string;
  /** 项目主页 */
  homepage: string;
  /** 代码仓库地址 */
  repository: string;
  /** Issue 地址 */
  issues: string;
}

/** 安全读取字符串字段 */
const asString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/**
 * 读取应用包元信息
 * 仅展示仓库中已定义的链接，缺失时返回空字符串
 * @returns 包元信息
 */
export const readPackageMetadata = (): PackageMetadata => {
  try {
    const raw = readFileSync(join(app.getAppPath(), 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const repository = parsed.repository;
    const bugs = parsed.bugs;
    return {
      license: asString(parsed.license),
      homepage: asString(parsed.homepage),
      repository:
        repository && typeof repository === 'object'
          ? asString((repository as Record<string, unknown>).url)
          : asString(repository),
      issues:
        bugs && typeof bugs === 'object'
          ? asString((bugs as Record<string, unknown>).url)
          : '',
    };
  } catch {
    return { license: '', homepage: '', repository: '', issues: '' };
  }
};
