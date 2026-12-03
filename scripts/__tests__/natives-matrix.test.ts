// 平台原生包矩阵校验的解析层与夹具行为测试（临时目录，不依赖真实全平台包）
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** 矩阵脚本路径 */
const SCRIPT_PATH = path.join(process.cwd(), 'scripts', 'natives-matrix.mjs');

/** 测试结束后待清理的临时目录 */
const tempRoots: string[] = [];

/** 平台校验结果 */
interface MatrixPlatformResult {
  platform: string;
  status: string;
  jsVersion: string | null;
  expectedVersion: string | null;
  leafVersion: string | null;
  messages: string[];
}

/** 矩阵校验报告 */
interface MatrixReport {
  ok: boolean;
  root: string | null;
  jsVersion: string | null;
  expectedVersion: string | null;
  warnings: string[];
  failures: string[];
  platforms: MatrixPlatformResult[];
}

/** 矩阵脚本执行结果 */
interface MatrixRun {
  status: number | null;
  report: MatrixReport | null;
  stderr: string;
}

/** 创建临时根目录并写入夹具文件 */
const createFixture = (files: Record<string, string>): string => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'yuna-natives-matrix-'));
  tempRoots.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, 'utf8');
  }
  return root;
};

/** 生成原生主包夹具 */
const nativesPackageFiles = (version: string): Record<string, string> => ({
  '@oh-my-pi/pi-natives/package.json': JSON.stringify({
    name: '@oh-my-pi/pi-natives',
    version,
    main: './native/index.js',
  }),
  '@oh-my-pi/pi-natives/native/index.js': 'export {};\n',
});

/** 生成平台 leaf 夹具 */
const leafFiles = (platform: string, version: string): Record<string, string> => {
  const addon = `./pi_natives.${platform}.node`;
  return {
    [`@oh-my-pi/pi-natives-${platform}/package.json`]: JSON.stringify({
      name: `@oh-my-pi/pi-natives-${platform}`,
      version,
      main: addon,
    }),
    [`@oh-my-pi/pi-natives-${platform}/pi_natives.${platform}.node`]: '',
  };
};

/** 生成指定 main 与文件名的平台 leaf 夹具（用于旧变体残留场景） */
const leafFilesWithMain = (params: {
  platform: string;
  version: string;
  main: string;
  fileName: string;
}): Record<string, string> => ({
  [`@oh-my-pi/pi-natives-${params.platform}/package.json`]: JSON.stringify({
    name: `@oh-my-pi/pi-natives-${params.platform}`,
    version: params.version,
    main: params.main,
  }),
  [`@oh-my-pi/pi-natives-${params.platform}/${params.fileName}`]: '',
});

/** 生成引擎包夹具（期望版本来源） */
const enginePackageFiles = (version: string): Record<string, string> => ({
  '@oh-my-pi/pi-coding-agent/package.json': JSON.stringify({
    name: '@oh-my-pi/pi-coding-agent',
    version,
  }),
});

/** 运行矩阵脚本并解析 JSON 报告 */
const runMatrix = (args: string[]): MatrixRun => {
  const result = spawnSync(process.execPath, [SCRIPT_PATH, ...args, '--json'], {
    encoding: 'utf8',
    cwd: process.cwd(),
    timeout: 30_000,
  });
  let report: MatrixReport | null = null;
  if (result.stdout) {
    try {
      report = JSON.parse(result.stdout) as MatrixReport;
    } catch {
      report = null;
    }
  }
  return { status: result.status, report, stderr: result.stderr };
};

afterEach(() => {
  let root = tempRoots.pop();
  while (root) {
    rmSync(root, { recursive: true, force: true });
    root = tempRoots.pop();
  }
});

describe('natives-matrix', () => {
  it('正常平台包通过校验', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.0'),
      ...enginePackageFiles('19.4.0'),
      ...leafFiles('win32-x64', '19.4.0'),
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-x64']);

    expect(run.status).toBe(0);
    expect(run.report?.ok).toBe(true);
    expect(run.report?.platforms).toHaveLength(1);
    expect(run.report?.platforms[0]?.status).toBe('pass');
    expect(run.report?.jsVersion).toBe('19.4.0');
    expect(run.report?.expectedVersion).toBe('19.4.0');
  });

  it('平台 leaf 缺失时返回非零', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.0'),
      ...enginePackageFiles('19.4.0'),
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-x64']);

    expect(run.status).toBe(1);
    expect(run.report?.ok).toBe(false);
    expect(run.report?.failures.join(' ')).toContain('平台 leaf 缺失');
  });

  it('leaf 版本与 JS 不一致时返回非零', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.0'),
      ...enginePackageFiles('19.4.0'),
      ...leafFiles('win32-x64', '19.2.0'),
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-x64']);

    expect(run.status).toBe(1);
    expect(run.report?.ok).toBe(false);
    expect(run.report?.failures.join(' ')).toContain('不一致');
  });

  it('arm64 版本不一致时同样返回非零（无回退）', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.0'),
      ...enginePackageFiles('19.4.0'),
      ...leafFiles('win32-arm64', '19.2.0'),
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-arm64']);

    expect(run.status).toBe(1);
    expect(run.report?.ok).toBe(false);
    expect(run.report?.platforms[0]?.status).toBe('fail');
    expect(run.report?.failures.join(' ')).toContain('不一致');
  });

  it('19.4.0 允许 -baseline 主文件与残留（保留双变体）', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.0'),
      ...enginePackageFiles('19.4.0'),
      ...leafFilesWithMain({
        platform: 'win32-x64',
        version: '19.4.0',
        main: './pi_natives.win32-x64-baseline.node',
        fileName: 'pi_natives.win32-x64-baseline.node',
      }),
      '@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-modern.node': '',
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-x64']);

    expect(run.status).toBe(0);
    expect(run.report?.ok).toBe(true);
    expect(run.report?.failures).toEqual([]);
  });

  it('19.4.1 起 leaf 主文件为 -baseline 时返回非零', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.1'),
      ...enginePackageFiles('19.4.1'),
      ...leafFilesWithMain({
        platform: 'win32-x64',
        version: '19.4.1',
        main: './pi_natives.win32-x64-baseline.node',
        fileName: 'pi_natives.win32-x64-baseline.node',
      }),
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-x64']);

    expect(run.status).toBe(1);
    expect(run.report?.ok).toBe(false);
    expect(run.report?.failures.join(' ')).toContain('旧变体残留');
    expect(run.report?.failures.join(' ')).toContain('单一 addon');
  });

  it('19.4.1 起 leaf 主文件为 -modern 时返回非零', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.1'),
      ...enginePackageFiles('19.4.1'),
      ...leafFilesWithMain({
        platform: 'linux-x64',
        version: '19.4.1',
        main: './pi_natives.linux-x64-modern.node',
        fileName: 'pi_natives.linux-x64-modern.node',
      }),
    });
    const run = runMatrix(['--root', root, '--platform', 'linux-x64']);

    expect(run.status).toBe(1);
    expect(run.report?.ok).toBe(false);
    expect(run.report?.failures.join(' ')).toContain('旧变体残留');
  });

  it('19.4.1 起 leaf 主文件正确但残留旧变体文件时返回非零', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.1'),
      ...enginePackageFiles('19.4.1'),
      ...leafFiles('win32-x64', '19.4.1'),
      '@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node': '',
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-x64']);

    expect(run.status).toBe(1);
    expect(run.report?.ok).toBe(false);
    expect(run.report?.failures.join(' ')).toContain('旧变体残留文件');
  });

  it('未知 addon 主文件名在双变体阶段也被拒绝', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.0'),
      ...enginePackageFiles('19.4.0'),
      ...leafFilesWithMain({
        platform: 'win32-x64',
        version: '19.4.0',
        main: './pi_natives.win32-x64-sse42.node',
        fileName: 'pi_natives.win32-x64-sse42.node',
      }),
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-x64']);

    expect(run.status).toBe(1);
    expect(run.report?.ok).toBe(false);
    expect(run.report?.failures.join(' ')).toContain('双变体命名约定');
  });

  it('arm64 平台 leaf 缺失时 fail-loud（无回退）', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.0'),
      ...enginePackageFiles('19.4.0'),
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-arm64']);

    expect(run.status).toBe(1);
    expect(run.report?.ok).toBe(false);
    expect(run.report?.failures.join(' ')).toContain('win32-arm64');
    expect(run.report?.failures.join(' ')).toContain('平台 leaf 缺失');
  });

  it('--check 未指定平台时校验全部六个平台', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.0'),
      ...enginePackageFiles('19.4.0'),
      ...leafFiles('win32-x64', '19.4.0'),
      ...leafFiles('win32-arm64', '19.4.0'),
      ...leafFiles('darwin-x64', '19.4.0'),
      ...leafFiles('darwin-arm64', '19.4.0'),
      ...leafFiles('linux-x64', '19.4.0'),
      ...leafFiles('linux-arm64', '19.4.0'),
    });
    const run = runMatrix(['--root', root, '--check']);

    expect(run.status).toBe(0);
    expect(run.report?.ok).toBe(true);
    expect(run.report?.platforms).toHaveLength(6);
  });

  it('JS 版本与引擎期望版本不一致时返回非零', () => {
    const root = createFixture({
      ...nativesPackageFiles('19.4.0'),
      ...enginePackageFiles('19.2.0'),
      ...leafFiles('win32-x64', '19.4.0'),
    });
    const run = runMatrix(['--root', root, '--platform', 'win32-x64']);

    expect(run.status).toBe(1);
    expect(run.report?.ok).toBe(false);
    expect(run.report?.failures.join(' ')).toContain('期望版本');
  });

  it('未知平台参数返回退出码 2', () => {
    const root = createFixture({ ...nativesPackageFiles('19.4.0') });
    const run = runMatrix(['--root', root, '--platform', 'freebsd-x64']);

    expect(run.status).toBe(2);
    expect(run.report).toBeNull();
    expect(run.stderr).toContain('未知平台');
  });
});
