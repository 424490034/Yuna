import path from 'node:path';

/** Yuna 插件包扩展名 */
export const YUNA_PLUGIN_PACKAGE_EXTENSION = '.yunaext';

/** ZIP 插件包扩展名 */
export const ZIP_PLUGIN_PACKAGE_EXTENSION = '.zip';

/** Yuna 插件包压缩类型 */
export type PluginArchiveType = 'zip' | 'yunaext';

/**
 * 解析插件包压缩类型
 * @param sourcePath 插件来源路径
 * @returns 压缩类型，非 Yuna 支持的格式返回 null
 */
export const resolvePluginArchiveType = (
  sourcePath: string,
): PluginArchiveType | null => {
  const extension = path.extname(sourcePath).toLowerCase();
  if (extension === ZIP_PLUGIN_PACKAGE_EXTENSION) {
    return 'zip';
  }
  if (extension === YUNA_PLUGIN_PACKAGE_EXTENSION) {
    return 'yunaext';
  }
  return null;
};

/**
 * 生成不支持的插件包格式提示
 * @param sourcePath 插件来源路径
 * @returns 提示文本
 */
export const describeUnsupportedPackageFormat = (
  sourcePath: string,
): string => {
  const extension = path.extname(sourcePath).toLowerCase();
  if (extension === '.moext') {
    return '插件包格式不受支持：旧版 .moext 容器不属于 Yuna 自有生态，请改用 .zip 或 .yunaext';
  }
  return '插件来源必须是目录、.zip 或 .yunaext 压缩包';
};
