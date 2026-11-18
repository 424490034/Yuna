/**
 * CL6 真实检查器矩阵：在工具可用的环境实跑 TS/Python/Java/Go/Rust 各一条真实路径。
 * 工具缺失时用例显式 it.skip（不伪装通过）；仓库内便携二进制可用时按真实路径执行。
 */

import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { discoverCleanseCatalog } from '../checkersCore';
import { runCheckerCommand } from '../executorAdapter';
import { parseCleanseDiagnostics } from '../parsersCore';
import type { CleanseDiagnostic, DiscoveredChecker } from '../cleanseTypes';

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 仓库内便携二进制搜索目录（与发现器口径一致） */
const REPO_PORTABLE_DIRS = ['.cleanse/bin', 'tools/cleanse-bin', 'node_modules/.bin'] as const;

/** Windows 可执行扩展名 */
const WINDOWS_SUFFIXES = ['.exe', '.cmd', '.bat', ''] as const;

/** 可执行解析结果 */
interface ResolvedExecutable {
  /** 绝对路径 */
  path: string;
}

/** 从定位命令输出中选择可直接启动的候选路径 */
function pickCandidate(output: string): string | undefined {
  const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (process.platform !== 'win32') return lines[0];
  return lines.find((line) => /\.(?:exe|cmd|bat)$/i.test(line)) ?? lines[0];
}

/** 探测系统 PATH 中的可执行文件 */
function systemExecutable(name: string): string | undefined {
  try {
    const locator = process.platform === 'win32' ? 'where' : 'which';
    const output = execFileSync(locator, [name], {
      encoding: 'utf8',
      timeout: 10_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return pickCandidate(output);
  } catch {
    return undefined;
  }
}

/** 探测仓库内便携二进制 */
function portableExecutable(name: string): string | undefined {
  const suffixes = process.platform === 'win32' ? WINDOWS_SUFFIXES : ['' as const];
  for (const dir of REPO_PORTABLE_DIRS) {
    for (const suffix of suffixes) {
      const candidate = path.resolve(process.cwd(), dir, `${name}${suffix}`);
      if (fsSyncIsFile(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

/** 同步判断是否普通文件（避免顶层 await） */
function fsSyncIsFile(target: string): boolean {
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

/** 解析可执行：系统优先，缺失时回退仓库便携目录 */
function resolveExecutable(name: string): ResolvedExecutable | undefined {
  const system = systemExecutable(name);
  if (system) return { path: system };
  const portable = portableExecutable(name);
  return portable ? { path: portable } : undefined;
}

/** 验证命令可真实运行（失败即视为不可用） */
function commandWorks(file: string, args: readonly string[]): boolean {
  try {
    // info Windows 下的 .cmd/.bat 包装器需要 shell 才能启动
    const shell = process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(file);
    execFileSync(file, [...args], { stdio: 'ignore', timeout: 20_000, ...(shell ? { shell: true } : {}) });
    return true;
  } catch {
    return false;
  }
}

/** 创建临时项目 */
async function createProject(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cleanse-real-'));
  tempDirs.push(dir);
  return dir;
}

/** 写文件并创建父目录 */
async function writeFile(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, 'utf8');
}

/** 构造注入式二进制探测（返回已解析路径，其余名称视为缺失） */
function binaryProbe(resolved: Readonly<Record<string, ResolvedExecutable | undefined>>): (
  names: readonly string[],
) => Promise<ReadonlyMap<string, string | undefined>> {
  return async (names) => {
    const map = new Map<string, string | undefined>();
    for (const name of names) {
      map.set(name, resolved[name]?.path);
    }
    return map;
  };
}

/** 运行已发现检查器并解析诊断 */
async function runDiscovered(
  root: string,
  prefix: string,
  probe?: (names: readonly string[]) => Promise<ReadonlyMap<string, string | undefined>>,
): Promise<CleanseDiagnostic[]> {
  const result = await discoverCleanseCatalog(root, probe ? { probeBinaries: probe } : {});
  const checker = result.checkers.find((item) => item.id.startsWith(prefix)) as DiscoveredChecker | undefined;
  expect(checker).toBeDefined();
  const output = await runCheckerCommand(
    checker!.binary,
    checker!.args,
    path.resolve(root, checker!.root),
    120_000,
  );
  return parseCleanseDiagnostics(checker!.parser, {
    checker: checker!.label,
    projectCwd: root,
    checkerCwd: path.resolve(root, checker!.root),
    stdout: output.stdout,
    stderr: output.stderr,
  });
}

// info 顶层探测一次，缺失工具的用例显式 skip
const tscExecutable = resolveExecutable('tsc');
const ruffExecutable = resolveExecutable('ruff');
const javacExecutable = resolveExecutable('javac');
const goExecutable = resolveExecutable('go');
const cargoExecutable = resolveExecutable('cargo');

// info Go 需要真实 go 工具链；Rust 需要 cargo 且 clippy 子命令可用
const goReady = Boolean(goExecutable && commandWorks(goExecutable.path, ['version']));
const rustReady = Boolean(
  cargoExecutable &&
    commandWorks(cargoExecutable.path, ['--version']) &&
    commandWorks(cargoExecutable.path, ['clippy', '--version']),
);

afterAll(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('真实检查器矩阵', () => {
  (tscExecutable ? it : it.skip)('TypeScript: tsc 真实解析类型错误', async () => {
    const root = await createProject();
    await writeFile(path.join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }));
    await writeFile(path.join(root, 'bad.ts'), "const value: number = 'not-a-number';\n");
    const diagnostics = await runDiscovered(root, 'jsts:tsc:');
    expect(diagnostics.length).toBeGreaterThanOrEqual(1);
  });

  (ruffExecutable ? it : it.skip)('Python: ruff 真实解析未使用导入', async () => {
    const root = await createProject();
    await writeFile(path.join(root, 'pyproject.toml'), '[project]\nname="demo"\nversion="0.0.0"\n');
    await writeFile(path.join(root, 'bad.py'), 'import os\n');
    const diagnostics = await runDiscovered(root, 'python:ruff:');
    expect(diagnostics.length).toBeGreaterThanOrEqual(1);
  });

  (javacExecutable ? it : it.skip)('Java: javac 真实解析类型错误', async () => {
    const root = await createProject();
    await writeFile(path.join(root, 'src', 'Bad.java'), 'class Bad { int value = "not-an-int"; }\n');
    const diagnostics = await runDiscovered(root, 'jvm:javac:');
    expect(diagnostics.length).toBeGreaterThanOrEqual(1);
  });

  (goReady ? it : it.skip)('Go: go vet 真实解析类型错误', async () => {
    const root = await createProject();
    await writeFile(path.join(root, 'go.mod'), 'module demo\n\ngo 1.21\n');
    await writeFile(
      path.join(root, 'bad.go'),
      'package main\n\nfunc main() {\n\tvar value int = "not-an-int"\n\t_ = value\n}\n',
    );
    const probe = binaryProbe({ go: goExecutable });
    const diagnostics = await runDiscovered(root, 'go:vet:', probe);
    expect(diagnostics.length).toBeGreaterThanOrEqual(1);
    expect(diagnostics.some((item) => /cannot use|invalid operation|cannot convert/.test(item.message))).toBe(true);
  });

  (rustReady ? it : it.skip)('Rust: cargo clippy 真实解析类型错误', async () => {
    const root = await createProject();
    await writeFile(
      path.join(root, 'Cargo.toml'),
      '[package]\nname = "demo"\nversion = "0.1.0"\nedition = "2021"\n',
    );
    await writeFile(
      path.join(root, 'src', 'main.rs'),
      'fn main() {\n    let value: i32 = "not-a-number";\n    let _ = value;\n}\n',
    );
    const probe = binaryProbe({ cargo: cargoExecutable });
    const diagnostics = await runDiscovered(root, 'rust:clippy:', probe);
    expect(diagnostics.length).toBeGreaterThanOrEqual(1);
    expect(diagnostics.some((item) => item.rule === 'E0308' || /mismatched types/.test(item.message))).toBe(true);
  });
});
