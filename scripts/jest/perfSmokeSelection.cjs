/**
 * 性能冒烟用例选择辅助
 *
 * 以性能入口脚本声明的显式路径为唯一来源，供默认配置校验与独立配置解除排除复用。
 */
const path = require('node:path');

/**
 * 从性能入口脚本提取显式用例路径
 *
 * @param {string} script 性能入口 npm 脚本
 * @returns {string[]} 相对仓库根的用例路径（统一正斜杠）
 */
function extractPerfSmokePaths(script) {
  // info 仅识别以 src/ 开头且以 .test.ts(x) 结尾的显式参数
  const tokens = String(script ?? '').match(/(?:^|\s)(src[\\/][^\s"']+\.test\.tsx?)(?=\s|$)/g) ?? [];
  return tokens.map((token) => token.trim().replace(/\\/g, '/'));
}

/**
 * 判断单个忽略正则是否命中任一绝对路径
 *
 * @param {string} pattern Jest 忽略正则
 * @param {string[]} absolutePaths 待匹配绝对路径
 * @returns {boolean} 是否命中
 */
function patternMatchesAnyPath(pattern, absolutePaths) {
  const regex = new RegExp(pattern);
  return absolutePaths.some((absolutePath) => regex.test(absolutePath));
}

/**
 * 过滤掉会排除性能用例的忽略正则
 *
 * @param {string[]} patterns 默认忽略正则
 * @param {string[]} absolutePaths 性能用例绝对路径
 * @returns {string[]} 保留的忽略正则
 */
function filterPerfIgnorePatterns(patterns, absolutePaths) {
  return patterns.filter((pattern) => !patternMatchesAnyPath(pattern, absolutePaths));
}

/**
 * 将相对用例路径转换为绝对路径
 *
 * @param {string} rootDir 仓库根目录
 * @param {string[]} relativePaths 相对用例路径
 * @returns {string[]} 绝对用例路径
 */
function toAbsolutePaths(rootDir, relativePaths) {
  return relativePaths.map((relativePath) => path.join(rootDir, relativePath));
}

/**
 * 将相对路径转为跨平台正则片段
 *
 * @param {string} relativePath 相对用例路径
 * @returns {string} 正则片段
 */
function toPathRegexSource(relativePath) {
  // info 先转义正则元字符，再把斜杠扩展为跨平台分隔符
  const escaped = relativePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return escaped.replace(/\//g, '[/\\\\]');
}

/**
 * 构建仅匹配性能用例的 testRegex
 *
 * @param {string[]} relativePaths 相对用例路径
 * @returns {string} 直接传给 Jest testRegex 的正则字符串
 */
function buildPerfSmokeTestRegex(relativePaths) {
  // info 无路径时使用永不匹配模式，避免误跑全量用例
  if (relativePaths.length === 0) {
    return '(?!)';
  }
  return `(?:${relativePaths.map(toPathRegexSource).join('|')})$`;
}

module.exports = {
  extractPerfSmokePaths,
  patternMatchesAnyPath,
  filterPerfIgnorePatterns,
  toAbsolutePaths,
  buildPerfSmokeTestRegex,
};
