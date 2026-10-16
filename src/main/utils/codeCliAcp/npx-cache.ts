// info npx 缓存条目计算：解析 npm 使用的 _npx/<hash> 目录，供冷启动预算判定
// info hash = sha512(包集排序后以 \n 连接).hex[..16]；npm_config_cache 缺失或包集不可解析时返回 null（不可判定）

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';

// info 启动规格（命令 + 参数 + 环境）
export interface NpxCacheSpec {
  // info spawn 命令
  command: string;
  // info spawn 参数
  args: string[];
  // info spawn 环境（取 npm_config_cache 作为缓存根）
  env?: Record<string, string>;
}

// info 是否为 npx 可执行（npx / npx.cmd / npx.exe）
function isNpxExecutable(name: string): boolean {
  const base = basename(name).toLowerCase();
  return base === 'npx' || base === 'npx.cmd' || base === 'npx.exe';
}

// info 取 npx CLI 参数：命令本身为 npx 时即 args；否则首参为 npx-cli.js/.cjs 时取其后
function npxCliArgs(spec: NpxCacheSpec): string[] | null {
  if (isNpxExecutable(spec.command)) {
    return spec.args;
  }
  const [first, ...rest] = spec.args;
  if (first !== undefined && (first.endsWith('npx-cli.js') || first.endsWith('npx-cli.cjs'))) {
    return rest;
  }
  return null;
}

// info 显式包集（--package/-p <值>、--package=<值>、-p=<值>）
function explicitPackageSpecs(args: string[]): string[] {
  const packages: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] as string;
    if (arg === '--') {
      break;
    }
    if (arg === '--package' || arg === '-p') {
      const value = args[i + 1];
      if (value !== undefined && value.trim() !== '') {
        packages.push(value);
      }
      i += 1;
      continue;
    }
    if (arg.startsWith('--package=')) {
      const value = arg.slice('--package='.length);
      if (value.trim() !== '') {
        packages.push(value);
      }
      continue;
    }
    if (arg.startsWith('-p=')) {
      const value = arg.slice('-p='.length);
      if (value.trim() !== '') {
        packages.push(value);
      }
    }
  }
  return packages;
}

// info 取首个位置参数包（跳过选项及其值）
function firstPositionalPackage(args: string[]): string | null {
  const withValue = new Set(['--package', '-p', '--cache', '--userconfig', '--call', '-c', '--script-shell', '--shell']);
  const withEqPrefix = [
    '--package=',
    '-p=',
    '--cache=',
    '--userconfig=',
    '--call=',
    '-c=',
    '--script-shell=',
    '--shell=',
  ];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] as string;
    if (arg === '--') {
      const value = args[i + 1];
      return value !== undefined && value.trim() !== '' ? value : null;
    }
    if (withValue.has(arg)) {
      i += 1;
      continue;
    }
    if (withEqPrefix.some((prefix) => arg.startsWith(prefix))) {
      continue;
    }
    if (arg.startsWith('-')) {
      continue;
    }
    return arg;
  }
  return null;
}

// info 计算 npm npx 缓存 hash（包集排序后以 \n 连接，取 sha512 前 16 位十六进制）
export function npmNpxCacheHash(packages: string[]): string {
  const sorted = [...packages].sort();
  const digest = createHash('sha512').update(sorted.join('\n'), 'utf8').digest('hex');
  return digest.slice(0, 16);
}

// info 计算 npx 缓存条目绝对路径（不可判定返回 null）
export function computedNpxCacheEntry(spec: NpxCacheSpec): string | null {
  const npmCache = spec.env?.npm_config_cache;
  if (npmCache === undefined || npmCache === '') {
    return null;
  }
  const args = npxCliArgs(spec);
  if (args === null) {
    return null;
  }
  const explicit = explicitPackageSpecs(args);
  let packages: string[] | null = explicit.length > 0 ? explicit : null;
  if (packages === null) {
    const positional = firstPositionalPackage(args);
    packages = positional !== null ? [positional] : null;
  }
  if (packages === null) {
    return null;
  }
  return join(npmCache, '_npx', npmNpxCacheHash(packages));
}

// info 判定 npx 包缓存条目是否已存在：true 已缓存 / false 未缓存（首装）/ undefined 不可判定
export function isNpxPackageCached(spec: NpxCacheSpec): boolean | undefined {
  const entry = computedNpxCacheEntry(spec);
  if (entry === null) {
    return undefined;
  }
  return existsSync(entry);
}
