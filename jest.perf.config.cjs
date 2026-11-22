/**
 * 性能冒烟独立 Jest 配置
 *
 * 复用默认配置，仅解除性能用例的默认忽略规则；转译、环境与 setup 保持不变。
 */
const {
  buildPerfSmokeTestRegex,
  extractPerfSmokePaths,
  filterPerfIgnorePatterns,
  toAbsolutePaths,
} = require('./scripts/jest/perfSmokeSelection.cjs');
const packageJson = require('./package.json');

/** 仓库根目录（配置文件所在目录） */
const rootDir = __dirname;

/** 性能入口脚本声明的显式用例路径 */
const perfRelativePaths = extractPerfSmokePaths(packageJson.scripts['test:perf:smoke']);

/** 性能用例绝对路径 */
const perfAbsolutePaths = toAbsolutePaths(rootDir, perfRelativePaths);

/** 默认 Jest 配置 */
const baseConfig = packageJson.jest;

module.exports = {
  ...baseConfig,
  rootDir,
  // info 独立入口只收集性能用例，防止误跑全量
  testRegex: [buildPerfSmokeTestRegex(perfRelativePaths)],
  // info 仅移除会排除性能用例的规则，其它忽略规则原样保留
  testPathIgnorePatterns: filterPerfIgnorePatterns(
    baseConfig.testPathIgnorePatterns,
    perfAbsolutePaths,
  ),
};
