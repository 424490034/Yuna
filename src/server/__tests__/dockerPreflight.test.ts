/**
 * @jest-environment node
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** 前置检查报告 */
interface PreflightReport {
  ok: boolean;
  requiredEnv: string[];
  missingEnv: string[];
  issues: string[];
  guidance: string[];
}

/** 仓库根目录 */
const repoRoot = process.cwd();
/** 前置检查脚本 */
const script = path.join(repoRoot, 'scripts', 'docker-preflight.mjs');

/**
 * 执行前置检查并解析 JSON
 * @param options 执行选项
 * @returns 报告与状态码
 */
const runPreflight = (options: {
  root: string;
  env: NodeJS.ProcessEnv;
}): { report: PreflightReport; status: number; stdout: string } => {
  const result = spawnSync(
    process.execPath,
    [script, '--root', options.root, '--skip-docker', '--json'],
    { env: options.env, encoding: 'utf8' },
  );
  const stdout = result.stdout || '';
  let report: PreflightReport = {
    ok: false,
    requiredEnv: [],
    missingEnv: [],
    issues: [],
    guidance: [],
  };
  try {
    report = JSON.parse(stdout) as PreflightReport;
  } catch {
    report.issues = [stdout || result.stderr || 'no output'];
  }
  return { report, status: result.status ?? 1, stdout };
};

/** 基础环境 */
const baseEnv = { ...process.env, ARIA2_SECRET: '', YUNA_AUTH_TOKEN: '' };

/**
 * 写入构建前置检查所需文件
 * @param root 目标目录
 */
const populateFixture = async (root: string): Promise<void> => {
  const files: Record<string, string> = {
    Dockerfile: 'FROM scratch\n',
    'docker-compose.yml': [
      'services:',
      '  server:',
      '    image: demo',
      '    environment:',
      '      ARIA2_SECRET: "${ARIA2_SECRET:?required}"',
      '      YUNA_AUTH_TOKEN: "${YUNA_AUTH_TOKEN:?required}"',
      '',
    ].join('\n'),
    'deploy/nas/server-dependencies.json': '{}\n',
    'deploy/nas/aria2-entrypoint.sh': '#!/bin/sh\n',
    'deploy/nas/generate-sbom.mjs': 'export {};\n',
    'src/server/web/index.html': '<!doctype html>\n',
    '.env.example': 'ARIA2_SECRET=\nYUNA_AUTH_TOKEN=\n',
  };
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf8');
  }
};

describe('Docker 构建前置检查', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'yuna-docker-preflight-'));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('缺少必填密钥时阻断并给出恢复指引', () => {
    const { report, status } = runPreflight({ root: repoRoot, env: baseEnv });
    expect(status).toBe(1);
    expect(report.ok).toBe(false);
    expect(report.requiredEnv).toEqual(
      expect.arrayContaining(['ARIA2_SECRET', 'YUNA_AUTH_TOKEN']),
    );
    expect(report.missingEnv).toEqual(
      expect.arrayContaining(['ARIA2_SECRET', 'YUNA_AUTH_TOKEN']),
    );
    expect(report.guidance.join('\n')).toContain('.env.example');
    expect(report.guidance.join('\n')).toContain('ARIA2_SECRET');
  });

  it('密钥齐全时通过文件与环境变量检查', () => {
    const { report, status } = runPreflight({
      root: repoRoot,
      env: {
        ...process.env,
        ARIA2_SECRET: 'rpc-secret-value',
        YUNA_AUTH_TOKEN: 'access-token-value',
      },
    });
    expect(status).toBe(0);
    expect(report.ok).toBe(true);
    expect(report.missingEnv).toEqual([]);
  });

  it('.env 提供必填变量时通过', async () => {
    await populateFixture(tempRoot);
    await writeFile(
      path.join(tempRoot, '.env'),
      [
        'export ARIA2_SECRET="rpc-secret-value"',
        "YUNA_AUTH_TOKEN='access-token-value' # inline comment",
        '',
      ].join('\n'),
      'utf8',
    );
    const { report, status } = runPreflight({
      root: tempRoot,
      env: baseEnv,
    });
    expect(status).toBe(0);
    expect(report.ok).toBe(true);
    expect(report.missingEnv).toEqual([]);
  });

  it('真实进程环境变量优先于 .env', async () => {
    await populateFixture(tempRoot);
    await writeFile(
      path.join(tempRoot, '.env'),
      'ARIA2_SECRET=\nYUNA_AUTH_TOKEN=\n',
      'utf8',
    );
    const { report, status } = runPreflight({
      root: tempRoot,
      env: {
        ...process.env,
        ARIA2_SECRET: 'process-secret-value',
        YUNA_AUTH_TOKEN: 'process-token-value',
      },
    });
    expect(status).toBe(0);
    expect(report.ok).toBe(true);
    expect(report.missingEnv).toEqual([]);
  });

  it('.env 仅提供部分变量时报告剩余缺失项', async () => {
    await populateFixture(tempRoot);
    await writeFile(
      path.join(tempRoot, '.env'),
      'ARIA2_SECRET=rpc-secret-value\n',
      'utf8',
    );
    const { report, status } = runPreflight({
      root: tempRoot,
      env: baseEnv,
    });
    expect(status).toBe(1);
    expect(report.missingEnv).toEqual(['YUNA_AUTH_TOKEN']);
  });

  it('裁剪构建上下文缺少文件时阻断并提示在完整检出目录执行', () => {
    const { report, status } = runPreflight({
      root: tempRoot,
      env: {
        ...process.env,
        ARIA2_SECRET: 'rpc-secret-value',
        YUNA_AUTH_TOKEN: 'access-token-value',
      },
    });
    expect(status).toBe(1);
    expect(report.issues.join('\n')).toContain('Dockerfile');
    expect(report.issues.join('\n')).toContain('deploy/nas/server-dependencies.json');
    expect(report.guidance.join('\n')).toContain('--root');
  });

  it('compose 未声明必填变量时阻断', async () => {
    await writeFile(
      path.join(tempRoot, 'docker-compose.yml'),
      'services:\n  server:\n    image: demo\n',
      'utf8',
    );
    const { report } = runPreflight({
      root: tempRoot,
      env: {
        ...process.env,
        ARIA2_SECRET: 'rpc-secret-value',
        YUNA_AUTH_TOKEN: 'access-token-value',
      },
    });
    expect(report.issues.join('\n')).toContain('未声明任何必填环境变量');
  });

  it('帮助输出包含用法说明', () => {
    const output = execFileSync(process.execPath, [script, '--help'], {
      encoding: 'utf8',
    });
    expect(output).toContain('--skip-docker');
    expect(output).toContain('--root');
  });
});
