import { realpathSync } from 'node:fs';
import path from 'node:path';

/**
 * 规范化输出名称身份
 * Windows 与 macOS 默认按大小写不敏感处理，避免同名文件绕过去重
 * @param value 原始名称
 * @returns 归一化名称
 */
export const outputNameIdentity = (value: string): string =>
  process.platform === 'darwin' || process.platform === 'win32'
    ? value.normalize('NFD').toLowerCase()
    : value;

/**
 * 解析输出路径身份
 * 已存在的祖先目录通过 realpath 解析，未创建的后缀保持原样，兼容符号链接与别名
 * @param value 原始路径
 * @returns 归一化绝对路径
 */
export const outputPathIdentity = (value: string): string => {
  /**
   * 递归解析已存在的祖先目录
   * @param ancestor 当前祖先路径
   * @param suffix 尚未创建的后缀
   * @returns 归一化路径
   */
  const resolveAncestor = (ancestor: string, suffix: string[]): string => {
    try {
      return outputNameIdentity(path.join(realpathSync(ancestor), ...suffix));
    } catch {
      const parent = path.dirname(ancestor);
      if (parent === ancestor) {
        return outputNameIdentity(path.resolve(value));
      }
      return resolveAncestor(parent, [path.basename(ancestor), ...suffix]);
    }
  };
  return resolveAncestor(path.resolve(value), []);
};

/**
 * 判断候选路径是否位于根路径之下（包含根路径本身）
 * @param root 根路径
 * @param candidate 候选路径
 * @returns 是否位于根路径内
 */
export const isPathWithin = (root: string, candidate: string): boolean => {
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
};

/**
 * 判断两个目录是否存在重叠
 * 任一目录包含另一目录即视为重叠
 * @param left 左侧目录
 * @param right 右侧目录
 * @returns 是否重叠
 */
export const directoriesOverlap = (left: string, right: string): boolean =>
  isPathWithin(left, right) || isPathWithin(right, left);
