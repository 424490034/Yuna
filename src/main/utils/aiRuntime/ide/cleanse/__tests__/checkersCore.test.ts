/**
 * 检查器发现单测（AG1）
 * 覆盖：双通道检出（配置+二进制）、配置缺失跳过、二进制缺失跳过、空项目不炸
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { discoverCleanseCheckers, pickExecutableCandidate } from '../checkersCore';
import type { CleanseProbe } from '../cleanseTypes';

/** 临时项目目录集合，测试后统一清理 */
const dirs: string[] = [];

/** 构造临时项目目录并写入文件清单 */
function makeProject(files: string[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'yuna-cleanse-checkers-'));
  dirs.push(dir);
  for (const file of files) {
    const full = path.join(dir, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, 'x', 'utf8');
  }
  return dir;
}

afterEach(() => {
  // 测试结束统一删除临时项目目录
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  dirs.length = 0;
});

/** 全部二进制可用的探测桩 */
const allBinaries: CleanseProbe = names =>
  Promise.resolve(new Map(names.map(name => [name, `/fake/bin/${name}`])));

/** 全部二进制缺失的探测桩 */
const noBinaries: CleanseProbe = names => Promise.resolve(new Map(names.map(name => [name, undefined])));

/** 仅指定二进制可用的探测桩 */
function onlyBinaries(...available: string[]): CleanseProbe {
  const set = new Set(available);
  return names => Promise.resolve(new Map(names.map(name => [name, set.has(name) ? `/fake/bin/${name}` : undefined])));
}

describe('discoverCleanseCheckers', () => {
  it('配置存在+二进制存在→检出 Rust clippy', async () => {
    const dir = makeProject(['app/Cargo.toml', 'app/src/main.rs']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: allBinaries });
    const clippy = found.find(item => item.id === 'rust:clippy:app');
    expect(clippy).toBeDefined();
    expect(clippy?.language).toBe('Rust');
    expect(clippy?.command).toContain('clippy');
    expect(clippy?.parser).toBe('rust');
  });

  it('Cargo.toml 存在但 cargo 缺失→跳过（二进制通道缺失）', async () => {
    const dir = makeProject(['Cargo.toml', 'src/main.rs']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: noBinaries });
    expect(found.find(item => item.id.startsWith('rust:'))).toBeUndefined();
  });

  it('cargo 存在但无 Cargo.toml→跳过（配置通道缺失）', async () => {
    const dir = makeProject(['src/main.rs', 'package.json']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: allBinaries });
    expect(found.find(item => item.language === 'Rust')).toBeUndefined();
  });

  it('仅 go 可用而 golangci-lint 缺失→golangci 条目不检出', async () => {
    const dir = makeProject(['go.mod', 'main.go', '.golangci.yml']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: onlyBinaries('go') });
    expect(found.find(item => item.id === 'go:golangci:.')).toBeUndefined();
  });

  it('golangci.yml+.go+golangci-lint 双通道齐备→检出 golangci', async () => {
    const dir = makeProject(['go.mod', 'main.go', '.golangci.yml']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: onlyBinaries('golangci-lint') });
    const golangci = found.find(item => item.id === 'go:golangci:.');
    expect(golangci).toBeDefined();
    expect(golangci?.binaries).toEqual(['golangci-lint']);
    expect(golangci?.parser).toBe('golangci');
  });

  it('pyproject.toml+.py+ruff 可用→检出 Python ruff', async () => {
    const dir = makeProject(['pyproject.toml', 'app.py']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: onlyBinaries('ruff') });
    const ruff = found.find(item => item.id === 'python:ruff:.');
    expect(ruff).toBeDefined();
    expect(ruff?.language).toBe('Python');
    expect(ruff?.command).toContain('ruff');
  });

  it('pyproject.toml 存在但无 .py 文件→源码门控拦截', async () => {
    const dir = makeProject(['pyproject.toml', 'README.md']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: allBinaries });
    expect(found.find(item => item.id.startsWith('python:'))).toBeUndefined();
  });

  it('tsconfig.json+.ts+tsc 可用→检出 tsc', async () => {
    const dir = makeProject(['tsconfig.json', 'src/index.ts']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: onlyBinaries('tsc') });
    const tsc = found.find(item => item.id === 'jsts:tsc:.');
    expect(tsc).toBeDefined();
    expect(tsc?.language).toBe('TypeScript');
    expect(tsc?.parser).toBe('tsc');
  });

  it('eslint.config.mjs+eslint 可用→检出 eslint', async () => {
    const dir = makeProject(['eslint.config.mjs', 'src/index.ts']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: onlyBinaries('eslint') });
    const eslint = found.find(item => item.id === 'jsts:eslint:.');
    expect(eslint).toBeDefined();
    expect(eslint?.parser).toBe('eslint');
  });

  it('.stylelintrc.json+stylelint 可用→检出 stylelint', async () => {
    const dir = makeProject(['.stylelintrc.json', 'src/app.css']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: onlyBinaries('stylelint') });
    const stylelint = found.find(item => item.id === 'css:stylelint:.');
    expect(stylelint).toBeDefined();
    expect(stylelint?.parser).toBe('stylelint');
  });

  it('jest.config.js→检出 jest（无源码门控）', async () => {
    const dir = makeProject(['jest.config.js', 'package.json']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: onlyBinaries('jest') });
    const jest_ = found.find(item => item.id === 'jsts:jest:.');
    expect(jest_).toBeDefined();
  });

  it('无任何标记文件的空项目→返回空数组不炸', async () => {
    const dir = makeProject(['README.md']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: allBinaries });
    expect(found).toEqual([]);
  });

  it('node_modules 内的标记文件被忽略不误检', async () => {
    const dir = makeProject(['node_modules/pkg/Cargo.toml', 'README.md']);
    const found = await discoverCleanseCheckers(dir, { probeBinaries: allBinaries });
    expect(found).toEqual([]);
  });
});

/** Windows where 输出挑选可直接启动候选（跳过无扩展名 shim） */
describe('pickExecutableCandidate', () => {
  it('win32 优先选择带扩展名的命令脚本', () => {
    const picked = pickExecutableCandidate(['D:\\nodejs\\tsc', 'D:\\nodejs\\tsc.cmd'], 'win32');
    expect(picked).toBe('D:\\nodejs\\tsc.cmd');
  });

  it('win32 仅有 exe 时选择 exe', () => {
    expect(pickExecutableCandidate(['C:\\bin\\cargo.exe'], 'win32')).toBe('C:\\bin\\cargo.exe');
  });

  it('非 win32 取首行', () => {
    expect(pickExecutableCandidate(['/usr/bin/tsc', '/opt/tsc'], 'linux')).toBe('/usr/bin/tsc');
  });
});
