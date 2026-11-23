import packageExclusions from './packageExclusions.json';
import { PLUGIN_SIGNATURE_FILE } from './signature';

/** 打包与摘要忽略的目录名 */
export const PACKAGE_IGNORED_DIRECTORY_NAMES: ReadonlySet<string> = new Set(
  packageExclusions.ignoredDirectories,
);

/** 打包与摘要忽略的文件名 */
export const PACKAGE_IGNORED_FILE_NAMES: ReadonlySet<string> = new Set(
  packageExclusions.ignoredFiles,
);

/** 打包与摘要忽略的文件名模式 */
const PACKAGE_IGNORED_FILE_PATTERNS: readonly RegExp[] =
  packageExclusions.ignoredFilePatterns.map(
    (pattern) => new RegExp(pattern, 'i'),
  );

/**
 * 判断目录名是否不参与打包
 * @param name 条目名
 * @returns 是否忽略
 */
export const isIgnoredPackageDirectory = (name: string): boolean =>
  PACKAGE_IGNORED_DIRECTORY_NAMES.has(name);

/**
 * 判断文件名是否不参与打包
 * @param name 条目名
 * @returns 是否忽略
 */
export const isIgnoredPackageFile = (name: string): boolean =>
  PACKAGE_IGNORED_FILE_NAMES.has(name) ||
  PACKAGE_IGNORED_FILE_PATTERNS.some((pattern) => pattern.test(name));

/**
 * 判断条目名是否不参与打包
 * @param name 条目名
 * @returns 是否忽略
 */
export const isIgnoredPackageEntry = (name: string): boolean =>
  isIgnoredPackageDirectory(name) || isIgnoredPackageFile(name);

/**
 * 判断包内相对路径是否不参与打包
 * @param relativePath 包内相对路径
 * @returns 是否忽略
 */
export const isIgnoredPackagePath = (relativePath: string): boolean => {
  const segments = relativePath
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    return false;
  }
  const fileName = segments[segments.length - 1] ?? '';
  return (
    segments
      .slice(0, -1)
      .some((segment) => isIgnoredPackageDirectory(segment)) ||
    isIgnoredPackageFile(fileName)
  );
};

/** 包摘要始终排除的根级路径 */
export const PACKAGE_DIGEST_ALWAYS_EXCLUDED: readonly string[] = [
  PLUGIN_SIGNATURE_FILE,
];
