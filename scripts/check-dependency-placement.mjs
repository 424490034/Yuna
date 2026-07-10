/**
 * 检查 dependency 包放置位置是否正确
 *
 * 检查项：
 *   1. @types/* 包不应在 dependencies 中（应放 devDependencies）
 *   2. 在 src/main/ 中找不到引用的包可能应放 devDependencies
 *
 * 用法: node scripts/check-dependency-placement.mjs
 * 退出码: 0=通过, 1=有错误
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const rootDir = process.cwd();
const mainDir = join(rootDir, 'src', 'main');

// ── 读取 package.json ──────────────────────────────────────────────
const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf-8'));
const dependencies = Object.keys(pkg.dependencies || {});

// ── 扫描 src/main/ 中的 import ─────────────────────────────────────
function* walkFiles(dir) {
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkFiles(fullPath);
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      yield fullPath;
    }
  }
}

/**
 * 判断一个 specifier 是否是合法的 npm 包名
 */
function isValidNpmPackage(specifier) {
  if (specifier.includes('${')) return false;
  if (/\s/.test(specifier)) return false;
  if (specifier === 'src') return false;
  if (/^(@[a-z0-9][a-z0-9\-_\.]*\/)?[a-z0-9][a-z0-9\-_\.]*$/.test(specifier)) return true;
  if (/^node:[a-z_]+$/.test(specifier)) return true;
  return false;
}

const mainImports = new Set();

for (const filePath of walkFiles(mainDir)) {
  let content = readFileSync(filePath, 'utf-8');
  // 去除模板字面量，避免误匹配
  content = content.replace(/`[\s\S]*?`/g, '');

  const importRegex = /(?:from|require)\s*['"]([^'"]+)['"]/g;
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    const specifier = match[1];
    if (specifier.startsWith('.') || specifier.startsWith('/')) continue;
    if (!isValidNpmPackage(specifier)) continue;

    const parts = specifier.split('/');
    const pkgName = specifier.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
    if (pkgName) mainImports.add(pkgName);
  }
}

// ── 执行检查 ────────────────────────────────────────────────────────
let hasErrors = false;

for (const dep of dependencies) {
  // 规则 1: @types/* 不应在 dependencies 中
  if (dep.startsWith('@types/')) {
    console.error(`[错误] "${dep}" 是类型定义包，应放在 devDependencies 中`);
    hasErrors = true;
    continue;
  }

  // 规则 2: 如果在 src/main/ 中找不到引用，可能应放 devDependencies
  if (!mainImports.has(dep)) {
    console.error(`[错误] "${dep}" 在 src/main/ 中未找到引用，可能应放在 devDependencies 中`);
    hasErrors = true;
  }
}

if (hasErrors) {
  console.error('\n存在依赖放置错误，请将有问题的包移入 devDependencies。');
  process.exit(1);
} else {
  console.log('✓ 所有依赖放置位置正确');
  process.exit(0);
}
