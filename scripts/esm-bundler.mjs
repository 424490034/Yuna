#!/usr/bin/env node

/**
 * esm-bundler.mjs
 *
 * 将 ESM 模块及其依赖打包为 CJS 兼容格式
 * 解决纯 ESM 模块无法在 CJS 主进程中加载的问题
 *
 * 方案：
 * 1. 解析 ESM 模块的依赖图
 * 2. 将 ESM 模块转换为 CJS 兼容格式
 * 3. 输出到 build/pi-agent/ 目录
 */

import { createRequire } from 'module';
import { join, dirname, basename, relative } from 'path';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, copyFileSync, readlinkSync, lstatSync, symlinkSync } from 'fs';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '../..');
const OUTPUT = join(ROOT, 'build', 'pi-agent');
const NODE_MODULES = join(ROOT, 'node_modules');

console.log('📦 开始打包 ESM 模块...');
console.log('   输出目录:', OUTPUT);

// 需要打包的 ESM 模块
const ESM_PACKAGES = [
  '@mariozechner/pi-coding-agent',
  '@mariozechner/pi-agent-core',
  '@mariozechner/pi-ai',
];

// 解析包的真实路径
function resolvePackagePath(pkgName) {
  const pkgPath = join(NODE_MODULES, pkgName);
  if (!existsSync(pkgPath)) {
    throw new Error(`Package not found: ${pkgName}`);
  }

  try {
    const realPath = readlinkSync(pkgPath);
    if (existsSync(realPath)) {
      return realPath;
    }
  } catch {
    // 不是符号链接，使用原路径
  }

  return pkgPath;
}

// 解析 package.json
function parsePackageJson(pkgPath) {
  const pkgJsonPath = join(pkgPath, 'package.json');
  if (!existsSync(pkgJsonPath)) {
    return null;
  }
  return JSON.parse(readFileSync(pkgJsonPath, 'utf-8'));
}

// 收集依赖
function collectDependencies(pkgPath, collected = new Map(), seen = new Set()) {
  if (seen.has(pkgPath)) return collected;
  seen.add(pkgPath);

  const pkg = parsePackageJson(pkgPath);
  if (!pkg) return collected;

  const pkgName = pkg.name;
  if (!pkgName) return collected;

  collected.set(pkgPath, pkgName);

  // 收集 dependencies
  const deps = pkg.dependencies || {};
  for (const depName of Object.keys(deps)) {
    // 跳过 Node.js 内置模块
    if (depName.startsWith('node:')) continue;

    // 跳过某些已知的大型/复杂依赖
    if (depName.startsWith('@types/') || depName === 'typescript') continue;

    try {
      const depPath = resolvePackagePath(depName);
      if (!seen.has(depPath)) {
        collectDependencies(depPath, collected, seen);
      }
    } catch {
      // 依赖不存在，跳过
    }
  }

  return collected;
}

// 转换 ESM 为 CJS
function convertEsmToCjs(code, pkgPath) {
  // 简单的转换：处理 import/export
  let cjs = code;

  // 替换 import 语句
  cjs = cjs.replace(/^import\s+.*?from\s+['"](.+?)['"]/gm, (match, spec) => {
    if (spec.startsWith('#') || spec.startsWith('node:')) {
      return match; // 保留 subpath imports 和 node: 模块
    }
    return `const ${spec.replace(/[^a-zA-Z0-9_]/g, '_')} = require('${spec}')`;
  });

  // 替换 export default
  cjs = cjs.replace(/export\s+default\s+(.+?);/gm, 'module.exports = $1;');

  // 替换 export const/function/class
  cjs = cjs.replace(/export\s+(const|function|class|let|var)\s+(.+?)\s*=/gm, (match, type, name) => {
    return `${type} ${name} =`;
  });

  return cjs;
}

// 复制并转换文件
function processFile(src, dest, pkgPath) {
  if (!existsSync(src)) return;

  const ext = basename(src);

  // 跳过测试和类型文件
  if (ext.endsWith('.test.js') || ext.endsWith('.d.ts') || ext.endsWith('.map')) {
    return;
  }

  mkdirSync(dirname(dest), { recursive: true });

  if (src.endsWith('.js') || src.endsWith('.mjs')) {
    try {
      const code = readFileSync(src, 'utf-8');
      const cjs = convertEsmToCjs(code, pkgPath);
      writeFileSync(dest.replace(/\.mjs$/, '.js'), cjs);
    } catch {
      // 无法读取，复制原文件
      copyFileSync(src, dest);
    }
  } else {
    copyFileSync(src, dest);
  }
}

// 递归复制目录
function copyDir(src, dest, pkgPath) {
  if (!existsSync(src)) return;
  mkdirSync(dest, { recursive: true });

  try {
    const entries = readdirSync(src);
    for (const entry of entries) {
      // 跳过隐藏文件和目录
      if (entry.startsWith('.') || entry === 'node_modules') continue;

      const srcPath = join(src, entry);
      const destPath = join(dest, entry);

      try {
        const stat = lstatSync(srcPath);
        if (stat.isDirectory()) {
          copyDir(srcPath, destPath, pkgPath);
        } else if (stat.isFile()) {
          processFile(srcPath, destPath, pkgPath);
        }
      } catch {
        // 忽略
      }
    }
  } catch {
    // 忽略
  }
}

// 主流程
async function main() {
  // 清理输出目录
  if (existsSync(OUTPUT)) {
    rmSync(OUTPUT, { recursive: true, force: true });
  }
  mkdirSync(OUTPUT, { recursive: true });

  // 收集所有需要打包的模块
  console.log('   收集依赖...');
  const allDeps = new Map();

  for (const pkgName of ESM_PACKAGES) {
    try {
      const pkgPath = resolvePackagePath(pkgName);
      collectDependencies(pkgPath, allDeps);
    } catch (err) {
      console.warn(`   ⚠️ 无法解析 ${pkgName}:`, err.message);
    }
  }

  console.log(`   发现 ${allDeps.size} 个模块`);

  // 复制并处理每个模块
  for (const [pkgPath, pkgName] of allDeps) {
    const dest = join(OUTPUT, 'node_modules', pkgName);
    console.log(`   打包 ${pkgName}...`);
    copyDir(pkgPath, dest, pkgPath);
  }

  // 创建 package.json
  const mainPkg = parsePackageJson(resolvePackagePath('@mariozechner/pi-coding-agent'));
  if (mainPkg) {
    writeFileSync(
      join(OUTPUT, 'package.json'),
      JSON.stringify({
        name: 'pi-agent-bundle',
        version: mainPkg.version || '1.0.0',
        type: 'commonjs',
        main: mainPkg.exports?.['.'] || mainPkg.main || 'dist/index.js',
      }, null, 2)
    );
  }

  console.log('✅ 打包完成:', OUTPUT);
}

main().catch(console.error);
