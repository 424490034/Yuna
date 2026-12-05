#!/usr/bin/env node

// info Rust 工具链固定与 PATH 注入检查
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import rustToolchain from './lib/rustToolchain.cjs';

// info 固定通道与最低版本
const { PINNED_RUST_CHANNEL, MIN_RUST_VERSION, parseRustcVersion, isRustVersionAtLeast, mergePathEntries } =
  rustToolchain;

// info 路径分隔符
const PATH_DELIMITER = process.platform === 'win32' ? ';' : ':';

// info 可执行文件后缀
const EXECUTABLE_SUFFIXES = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];

/**
 * 判断路径是否为可执行文件
 * @param {string} filePath 文件路径
 * @returns {boolean} 是否存在
 */
function isExecutable(filePath) {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * 在目录中查找可执行文件
 * @param {string} dir 目录
 * @param {string} name 可执行文件名
 * @returns {string} 命中路径，未命中返回空字符串
 */
function findInDir(dir, name) {
  for (const suffix of EXECUTABLE_SUFFIXES) {
    const candidate = path.join(dir, `${name}${suffix}`);
    if (isExecutable(candidate)) return candidate;
  }
  return '';
}

/**
 * 在 PATH 与额外目录中查找可执行文件
 * @param {string} name 可执行文件名
 * @param {string[]} [extraDirs] 额外目录
 * @returns {string} 命中路径，未命中返回空字符串
 */
function findExecutable(name, extraDirs = []) {
  const dirs = [...extraDirs, ...String(process.env.PATH ?? '').split(PATH_DELIMITER)];
  for (const dir of dirs) {
    if (!dir) continue;
    const hit = findInDir(dir, name);
    if (hit) return hit;
  }
  return '';
}

/**
 * 查找 Visual Studio 安装目录
 * @returns {string} 安装目录，未命中返回空字符串
 */
function findVisualStudioInstall() {
  if (process.platform !== 'win32') return '';
  const vswhere = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (!existsSync(vswhere)) return '';
  const result = spawnSync(
    vswhere,
    ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'],
    { encoding: 'utf8', windowsHide: true },
  );
  return result.status === 0 ? result.stdout.trim() : '';
}

/**
 * 计算 Visual Studio 自带 cmake/ninja 目录
 * @param {string} installPath Visual Studio 安装目录
 * @returns {string[]} 工具目录
 */
function getVisualStudioToolDirs(installPath) {
  if (!installPath) return [];
  const cmakeRoot = path.join(installPath, 'Common7', 'IDE', 'CommonExtensions', 'Microsoft', 'CMake');
  return [path.join(cmakeRoot, 'CMake', 'bin'), path.join(cmakeRoot, 'Ninja')];
}

/**
 * 读取 rustup 路径
 * @returns {string} rustup 路径
 */
function resolveRustup() {
  const cargoBin = path.join(homedir(), '.cargo', 'bin');
  return findExecutable('rustup', [cargoBin]);
}

/**
 * 读取已安装的 Rust 工具链
 * @param {string} rustupPath rustup 路径
 * @returns {string[]} 工具链列表
 */
function listToolchains(rustupPath) {
  const result = spawnSync(rustupPath, ['toolchain', 'list'], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) return [];
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * 读取固定工具链的 rustc 版本
 * @param {string} rustupPath rustup 路径
 * @returns {string} rustc 版本
 */
function readPinnedRustc(rustupPath) {
  const result = spawnSync(rustupPath, ['run', PINNED_RUST_CHANNEL, 'rustc', '--version'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) return '';
  return parseRustcVersion(result.stdout);
}

/**
 * 组装检查报告
 * @returns {{ok: boolean, rustup: string, channel: string, rustc: string, cmake: string, ninja: string, pathEntries: string[], errors: string[]}} 报告
 */
function buildReport() {
  const errors = [];
  const rustupPath = resolveRustup();
  if (!rustupPath) {
    errors.push('未找到 rustup；请先安装 rustup 并执行 rustup toolchain install ' + PINNED_RUST_CHANNEL);
  }
  const toolchains = rustupPath ? listToolchains(rustupPath) : [];
  const hasPinned = toolchains.some((item) => item.startsWith(PINNED_RUST_CHANNEL));
  if (rustupPath && !hasPinned) {
    errors.push(`未安装固定工具链 ${PINNED_RUST_CHANNEL}；请执行 rustup toolchain install ${PINNED_RUST_CHANNEL}`);
  }
  const rustcVersion = rustupPath ? readPinnedRustc(rustupPath) : '';
  if (rustupPath && hasPinned && !rustcVersion) {
    errors.push(`无法读取 ${PINNED_RUST_CHANNEL} 的 rustc 版本`);
  }
  if (rustcVersion && !isRustVersionAtLeast(rustcVersion, MIN_RUST_VERSION)) {
    errors.push(`rustc ${rustcVersion} 低于最低版本 ${MIN_RUST_VERSION}`);
  }
  const vsInstall = findVisualStudioInstall();
  const toolDirs = getVisualStudioToolDirs(vsInstall);
  const cmakePath = findExecutable('cmake', toolDirs);
  const ninjaPath = findExecutable('ninja', toolDirs);
  if (!cmakePath) errors.push('未找到 cmake；请安装 CMake 或 Visual Studio C++ 工具链');
  if (!ninjaPath) errors.push('未找到 ninja；请安装 Ninja 或 Visual Studio C++ 工具链');
  const pathEntries = mergePathEntries(
    [rustupPath, cmakePath, ninjaPath].filter(Boolean).map((filePath) => path.dirname(filePath)),
    '',
    PATH_DELIMITER,
  );
  return {
    ok: errors.length === 0,
    rustup: rustupPath,
    channel: PINNED_RUST_CHANNEL,
    rustc: rustcVersion,
    cmake: cmakePath,
    ninja: ninjaPath,
    pathEntries,
    errors,
  };
}

/**
 * 输出 PowerShell PATH 注入命令
 * @param {string[]} pathEntries PATH 条目
 * @returns {string[]} 命令行
 */
function buildPowerShellLines(pathEntries) {
  const joined = pathEntries.join(PATH_DELIMITER);
  return [`$env:PATH = "${joined};$env:PATH"`, `rustup run ${PINNED_RUST_CHANNEL} rustc --version`];
}

/**
 * 解析命令行参数
 * @param {string[]} argv 参数
 * @returns {{check: boolean, json: boolean, help: boolean}} 选项
 */
function parseArgs(argv) {
  const tokens = new Set(argv);
  return {
    check: tokens.has('--check'),
    json: tokens.has('--json'),
    help: tokens.has('--help') || tokens.has('-h'),
  };
}

/** 打印帮助 */
function printHelp() {
  console.log('用法: node scripts/rust-toolchain-env.mjs [--check] [--json]');
  console.log(`  --check  仅校验 rustup/${PINNED_RUST_CHANNEL}/cmake/ninja，失败返回 1`);
  console.log('  --json   输出机器可读报告');
  console.log('  默认输出 PowerShell PATH 注入命令');
}

/** 主入口 */
function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return 0;
  }
  const report = buildReport();
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`[rust] 通道=${report.channel} rustc=${report.rustc || '(缺失)'}`);
    console.log(`[rust] cmake=${report.cmake || '(缺失)'}`);
    console.log(`[rust] ninja=${report.ninja || '(缺失)'}`);
    for (const error of report.errors) console.error(`[rust] ${error}`);
    if (!options.check && report.ok) {
      console.log('\n# PowerShell PATH 注入');
      for (const line of buildPowerShellLines(report.pathEntries)) console.log(line);
    }
  }
  return options.check || options.json ? (report.ok ? 0 : 1) : report.ok ? 0 : 1;
}

// info 脚本直接执行
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}

export { buildReport, buildPowerShellLines, parseArgs };
