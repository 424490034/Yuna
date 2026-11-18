/** NAS 包平台类型 */
export type NasPlatform = 'synology' | 'fnos';

/** 平台模板占位符 */
export const NAS_PLACEHOLDERS = [
  '@VERSION@',
  '@ARCH@',
  '@CHECKSUM@',
  '@FNOS_PACKAGE_VERSION@',
  '@FNOS_PLATFORM@',
] as const;

/** 模板替换值 */
export interface NasTemplateValues {
  /** 应用版本 */
  version: string;
  /** 包架构 */
  arch: string;
  /** 包校验和 */
  checksum: string;
  /** fnOS 平台标识 */
  fnosPlatform: string;
}

/**
 * 替换 NAS 模板占位符
 * @param source 模板文本
 * @param values 替换值
 * @returns 替换后的文本
 */
export const replaceNasPlaceholders = (
  source: string,
  values: NasTemplateValues,
): string =>
  source
    .replaceAll('@VERSION@', values.version)
    .replaceAll('@ARCH@', values.arch)
    .replaceAll('@CHECKSUM@', values.checksum)
    .replaceAll('@FNOS_PACKAGE_VERSION@', values.version)
    .replaceAll('@FNOS_PLATFORM@', values.fnosPlatform);

/**
 * 检查文本中是否仍有模板占位符
 * @param source 待检查文本
 * @returns 命中的占位符
 */
export const findNasPlaceholders = (source: string): string[] =>
  NAS_PLACEHOLDERS.filter((placeholder) => source.includes(placeholder));

/**
 * 将架构转换为 fnOS 平台标识
 * @param arch 包架构
 * @returns fnOS 平台标识
 */
export const toFnosPlatform = (arch: string): string => {
  if (arch === 'x64') {
    return 'x86';
  }
  if (arch === 'arm64') {
    return 'arm';
  }
  throw new Error(`不支持的 fnOS 架构：${arch}`);
};

/**
 * 生成 NAS 包文件名
 * @param platform 平台
 * @param version 版本
 * @param arch 架构
 * @returns 包文件名
 */
export const buildNasArchiveName = (
  platform: NasPlatform,
  version: string,
  arch: string,
): string => {
  const suffix = platform === 'synology' ? 'spk' : 'fpk';
  return `Yuna-${version}-${platform}-${arch}.${suffix}`;
};

/**
 * 校验版本号格式
 * @param version 版本号
 * @returns 是否合法
 */
export const isValidVersion = (version: string): boolean =>
  /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version);
