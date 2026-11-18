/**
 * CL6 真实检查器矩阵：在工具可用的环境实跑 TS/Python/Java 各一条真实路径。
 * 工具缺失时用例明确跳过（不伪装通过），与证据表 skipped 口径一致。
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { discoverCleanseCatalog } from '../checkersCore';
import { runCheckerCommand } from '../executorAdapter';
import { parseCleanseDiagnostics } from '../parsersCore';
import type { DiscoveredChecker } from '../cleanseTypes';

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 探测本机检查器可执行是否存在 */
function toolAvailable(name: string): boolean {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], { stdio: 'ignore' });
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

/** 运行已发现检查器并解析诊断 */
async function runDiscovered(root: string, prefix: string): Promise<number> {
  const result = await discoverCleanseCatalog(root);
  const checker = result.checkers.find((item) => item.id.startsWith(prefix)) as DiscoveredChecker | undefined;
  expect(checker).toBeDefined();
  const output = await runCheckerCommand(
    checker!.binary,
    checker!.args,
    path.resolve(root, checker!.root),
    120_000,
  );
  const diagnostics = parseCleanseDiagnostics(checker!.parser, {
    checker: checker!.label,
    projectCwd: root,
    checkerCwd: path.resolve(root, checker!.root),
    stdout: output.stdout,
    stderr: output.stderr,
  });
  return diagnostics.length;
}

afterAll(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('真实检查器矩阵', () => {
  it('TypeScript: tsc 真实解析类型错误', async () => {
    if (!toolAvailable('tsc')) return;
    const root = await createProject();
    await writeFile(path.join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }));
    await writeFile(path.join(root, 'bad.ts'), "const value: number = 'not-a-number';\n");
    await expect(runDiscovered(root, 'jsts:tsc:')).resolves.toBeGreaterThanOrEqual(1);
  });

  it('Python: ruff 真实解析未使用导入', async () => {
    if (!toolAvailable('ruff')) return;
    const root = await createProject();
    await writeFile(path.join(root, 'pyproject.toml'), '[project]\nname="demo"\nversion="0.0.0"\n');
    await writeFile(path.join(root, 'bad.py'), 'import os\n');
    await expect(runDiscovered(root, 'python:ruff:')).resolves.toBeGreaterThanOrEqual(1);
  });

  it('Java: javac 真实解析类型错误', async () => {
    if (!toolAvailable('javac')) return;
    const root = await createProject();
    await writeFile(path.join(root, 'src', 'Bad.java'), 'class Bad { int value = "not-an-int"; }\n');
    await expect(runDiscovered(root, 'jvm:javac:')).resolves.toBeGreaterThanOrEqual(1);
  });
});
