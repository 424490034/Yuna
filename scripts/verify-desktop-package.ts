import { readFile } from 'node:fs/promises';

/** 单项校验结果 */
export interface DesktopPackageCheck {
  /** 检查标识 */
  id: string;
  /** 是否通过 */
  ok: boolean;
  /** 说明 */
  detail: string;
}

/** 判断是否为普通对象 */
const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

/**
 * 读取对象字段
 * @param value 原始值
 * @param key 字段名
 * @returns 字段值
 */
const read = (value: unknown, key: string): unknown =>
  asRecord(value)?.[key];

/**
 * 读取字符串
 * @param value 原始值
 * @returns 字符串或空串
 */
const readString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

/**
 * 读取对象数组
 * @param value 原始值
 * @returns 对象数组
 */
const readRecords = (value: unknown): Array<Record<string, unknown>> => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => asRecord(item))
    .filter((item): item is Record<string, unknown> => item !== null);
};

/**
 * 读取字符串数组
 * @param value 原始值
 * @returns 字符串数组
 */
const readStrings = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
};

/**
 * 收集协议 scheme
 * @param build 构建配置
 * @returns scheme 列表
 */
const collectSchemes = (build: unknown): string[] => {
  const protocols = readRecords(read(build, 'protocols'));
  return protocols.flatMap((item) => readStrings(item.schemes));
};

/**
 * 收集平台文件关联扩展名
 * @param build 构建配置
 * @param platform 平台
 * @returns 扩展名列表
 */
const collectFileExtensions = (build: unknown, platform: string): string[] => {
  const associations = readRecords(
    read(read(build, platform), 'fileAssociations'),
  );
  return associations
    .map((item) => readString(item.ext).toLowerCase())
    .filter(Boolean);
};

/**
 * 收集 extraResources 目标目录
 * @param build 构建配置
 * @param platform 平台
 * @returns 目标目录
 */
const collectExtraTargets = (build: unknown, platform: string): string[] => {
  const resources = readRecords(read(read(build, platform), 'extraResources'));
  return resources.map((item) => readString(item.to)).filter(Boolean);
};

/**
 * 校验桌面安装包配置
 * @param value package.json 解析结果
 * @returns 检查结果
 */
export const verifyDesktopPackageConfig = (
  value: unknown,
): DesktopPackageCheck[] => {
  const build = read(value, 'build');
  const schemes = collectSchemes(build);
  const checks: DesktopPackageCheck[] = [];
  const add = (id: string, ok: boolean, detail: string): void => {
    checks.push({ id, ok, detail });
  };

  add(
    'app-id',
    Boolean(readString(read(build, 'appId'))),
    'build.appId 必须存在',
  );
  add(
    'product-name',
    Boolean(readString(read(build, 'productName'))),
    'build.productName 必须存在',
  );
  add(
    'protocol-yuna',
    schemes.includes('yuna'),
    '必须注册 yuna: 协议',
  );
  add(
    'protocol-magnet',
    schemes.includes('magnet'),
    '必须注册 magnet: 协议',
  );

  for (const platform of ['win', 'mac', 'linux']) {
    const extensions = collectFileExtensions(build, platform);
    add(
      `file-torrent-${platform}`,
      extensions.includes('torrent'),
      `${platform} 必须关联 .torrent 文件`,
    );
  }
  add(
    'file-workspace-win',
    collectFileExtensions(build, 'win').includes('yuna-workspace'),
    'Windows 必须关联 .yuna-workspace 文件',
  );

  const linuxMimeTypes = readStrings(read(read(build, 'linux'), 'mimeTypes'));
  const desktopMimeType = readString(
    read(read(read(read(build, 'linux'), 'desktop'), 'entry'), 'MimeType'),
  );
  for (const mime of [
    'application/x-bittorrent',
    'x-scheme-handler/magnet',
    'x-scheme-handler/yuna',
  ]) {
    add(
      `linux-mime-${mime}`,
      linuxMimeTypes.includes(mime),
      `Linux mimeTypes 必须包含 ${mime}`,
    );
    add(
      `linux-desktop-${mime}`,
      desktopMimeType.includes(mime),
      `Linux desktop.MimeType 必须包含 ${mime}`,
    );
  }

  for (const platform of ['win', 'mac', 'linux']) {
    const targets = collectExtraTargets(build, platform);
    for (const target of ['bin', 'binaries', 'cli']) {
      add(
        `extra-${platform}-${target}`,
        targets.some((item) => item.startsWith(target)),
        `${platform} extraResources 必须包含 ${target}`,
      );
    }
  }

  const nsis = read(build, 'nsis');
  add(
    'nsis-per-machine',
    read(nsis, 'perMachine') === true,
    'NSIS 必须使用 perMachine 安装',
  );
  add(
    'nsis-installer-icon',
    Boolean(readString(read(nsis, 'installerIcon'))),
    'NSIS 必须配置 installerIcon',
  );
  add(
    'nsis-uninstaller-icon',
    Boolean(readString(read(nsis, 'uninstallerIcon'))),
    'NSIS 必须配置 uninstallerIcon',
  );
  add(
    'nsis-include',
    Boolean(readString(read(nsis, 'include'))),
    'NSIS 必须配置自定义 include 脚本',
  );
  add(
    'nsis-artifact',
    readString(read(read(build, 'win'), 'artifactName')).includes(
      '${version}',
    ),
    'Windows artifactName 必须包含版本号',
  );
  return checks;
};

/**
 * 读取并校验配置
 * @param configPath 配置路径
 * @returns 检查结果
 */
export const verifyDesktopPackageFile = async (
  configPath: string,
): Promise<DesktopPackageCheck[]> => {
  const raw = await readFile(configPath, 'utf8');
  return verifyDesktopPackageConfig(JSON.parse(raw) as unknown);
};


