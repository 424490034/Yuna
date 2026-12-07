#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * check-package-resources.cjs
 *
 * 用法：
 *   node scripts/check-package-resources.cjs
 *   node scripts/check-package-resources.cjs --platform win32 --require-build
 *   node scripts/check-package-resources.cjs --root <仓库目录>
 */

const path = require('node:path');
const {
  readBuildConfig,
  validateExtraResources,
  formatValidationReport,
} = require('./package-resources.cjs');

// 读取命令行参数值
function readOption(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

// 仓库根目录，默认取脚本上一级
const rootOption = readOption('--root');
const root = rootOption ? path.resolve(rootOption) : path.resolve(__dirname, '..');
// 目标平台，默认当前宿主平台
const platformId = readOption('--platform') || process.platform;
// 是否要求构建产物已就位
const requireBuildOutputs = process.argv.includes('--require-build');
// 目标架构，默认当前宿主架构（用于展开 extraResources 里的 ${arch} 模板）
const arch = readOption('--arch') || process.arch;

let buildConfig;
try {
  buildConfig = readBuildConfig(root);
} catch (error) {
  console.error(`读取 package.json 失败: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const result = validateExtraResources({ buildConfig, platformId, root, requireBuildOutputs, arch });
console.log(formatValidationReport(result));
process.exit(result.ok ? 0 : 1);
