import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  read,
  readRecords,
  readString,
  readStrings,
  type DesktopPackageCheck,
  type DesktopPackageCheckOptions,
} from './types';

/**
 * 收集协议 scheme
 * @param build 构建配置
 * @returns scheme 列表
 */
const collectSchemes = (build: unknown): string[] =>
  readRecords(read(build, 'protocols')).flatMap((item) =>
    readStrings(item.schemes),
  );

/**
 * 收集平台文件关联
 * @param build 构建配置
 * @param platform 平台
 * @returns 文件关联列表
 */
const collectAssociations = (
  build: unknown,
  platform: string,
): Array<Record<string, unknown>> =>
  readRecords(read(read(build, platform), 'fileAssociations'));

/**
 * 收集平台文件关联扩展名
 * @param build 构建配置
 * @param platform 平台
 * @returns 扩展名列表
 */
const collectFileExtensions = (build: unknown, platform: string): string[] =>
  collectAssociations(build, platform)
    .map((item) => readString(item.ext).toLowerCase())
    .filter(Boolean);

/**
 * 收集 extraResources 目标目录
 * @param build 构建配置
 * @param platform 平台
 * @returns 目标目录
 */
const collectExtraTargets = (build: unknown, platform: string): string[] =>
  readRecords(read(read(build, platform), 'extraResources'))
    .map((item) => readString(item.to))
    .filter(Boolean);

/**
 * 判断关联项是否包含指定 MIME 类型
 * @param build 构建配置
 * @param platform 平台
 * @param ext 扩展名
 * @param mimeType 期望 MIME 类型
 * @returns 是否匹配
 */
const hasAssociationMime = (
  build: unknown,
  platform: string,
  ext: string,
  mimeType: string,
): boolean =>
  collectAssociations(build, platform).some(
    (item) =>
      readString(item.ext).toLowerCase() === ext &&
      readString(item.mimeType) === mimeType,
  );

/**
 * 判断字符串数组是否包含指定值（忽略大小写）
 * @param value 原始值
 * @param expected 期望值
 * @returns 是否包含
 */
const includesInsensitive = (value: unknown, expected: string): boolean =>
  readStrings(value).some(
    (item) => item.toLowerCase() === expected.toLowerCase(),
  );

/**
 * 判断相对仓库路径对应文件是否存在
 * @param options 校验选项
 * @param relativePath 相对路径
 * @returns 是否可读取
 */
const fileExists = (
  options: DesktopPackageCheckOptions,
  relativePath: string,
): boolean => {
  if (!relativePath) {
    return false;
  }
  const rootDir = options.rootDir ?? process.cwd();
  return existsSync(path.resolve(rootDir, relativePath));
};

/**
 * 校验桌面安装包配置
 * @param value package.json 解析结果
 * @param options 校验选项
 * @returns 检查结果
 */
export const verifyPackageConfig = (
  value: unknown,
  options: DesktopPackageCheckOptions = {},
): DesktopPackageCheck[] => {
  const build = read(value, 'build');
  const win = read(build, 'win');
  const mac = read(build, 'mac');
  const linux = read(build, 'linux');
  const nsis = read(build, 'nsis');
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
    add(
      `file-torrent-${platform}`,
      collectFileExtensions(build, platform).includes('torrent'),
      `${platform} 必须关联 .torrent 文件`,
    );
  }
  add(
    'file-workspace-win',
    collectFileExtensions(build, 'win').includes('yuna-workspace'),
    'Windows 必须关联 .yuna-workspace 文件',
  );
  add(
    'mac-torrent-mime',
    hasAssociationMime(
      build,
      'mac',
      'torrent',
      'application/x-bittorrent',
    ),
    'mac .torrent 关联必须声明 application/x-bittorrent',
  );
  add(
    'linux-torrent-mime',
    hasAssociationMime(
      build,
      'linux',
      'torrent',
      'application/x-bittorrent',
    ),
    'Linux .torrent 关联必须声明 application/x-bittorrent',
  );

  const linuxMimeTypes = readStrings(read(linux, 'mimeTypes'));
  const desktopMimeType = readString(
    read(read(read(linux, 'desktop'), 'entry'), 'MimeType'),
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

  add(
    'asar-enabled',
    read(build, 'asar') === true,
    'build.asar 必须启用',
  );
  add(
    'win-executable-name',
    readString(read(win, 'executableName')) === 'yuna',
    'Windows executableName 必须为 yuna',
  );
  add(
    'win-artifact-version',
    readString(read(win, 'artifactName')).includes('${version}'),
    'Windows artifactName 必须包含版本号',
  );
  add(
    'win-artifact-product',
    readString(read(win, 'artifactName')).includes('${productName}'),
    'Windows artifactName 必须包含产品名',
  );
  add(
    'linux-target-appimage',
    includesInsensitive(read(linux, 'target'), 'AppImage'),
    'Linux target 必须包含 AppImage',
  );

  add(
    'nsis-per-machine',
    read(nsis, 'perMachine') === true,
    'NSIS 必须使用 perMachine 安装',
  );
  add(
    'nsis-one-click',
    read(nsis, 'oneClick') === false,
    'NSIS 必须使用向导式安装（oneClick=false）',
  );
  add(
    'nsis-change-dir',
    read(nsis, 'allowToChangeInstallationDirectory') === true,
    'NSIS 必须允许修改安装目录',
  );
  add(
    'nsis-shortcut-name',
    Boolean(readString(read(nsis, 'shortcutName'))),
    'NSIS 必须配置 shortcutName',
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
    'nsis-include-exists',
    fileExists(options, readString(read(nsis, 'include'))),
    `NSIS include 脚本必须存在：${readString(read(nsis, 'include'))}`,
  );
  add(
    'nsis-license',
    Boolean(readString(read(nsis, 'license'))),
    'NSIS 必须配置安装许可页',
  );
  add(
    'nsis-license-exists',
    fileExists(options, readString(read(nsis, 'license'))),
    `NSIS 许可文件必须存在：${readString(read(nsis, 'license'))}`,
  );
  add(
    'nsis-installer-icon-exists',
    fileExists(options, readString(read(nsis, 'installerIcon'))),
    `NSIS 安装图标必须存在：${readString(read(nsis, 'installerIcon'))}`,
  );
  add(
    'nsis-uninstaller-icon-exists',
    fileExists(options, readString(read(nsis, 'uninstallerIcon'))),
    `NSIS 卸载图标必须存在：${readString(read(nsis, 'uninstallerIcon'))}`,
  );

  add(
    'mac-signing-target',
    read(mac, 'notarize') === false,
    'macOS 当前必须明确标记不公证（notarize=false）',
  );
  return checks;
};
