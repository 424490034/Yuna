/**
 * @jest-environment node
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDeviceTokenStore } from '../auth/deviceTokenStore';
import { createPairingService } from '../auth/pairing';
import { startHarness } from './helpers/serverHarness';

/** CLI 入口路径 */
const CLI_PATH = path.resolve(
  process.cwd(),
  'tools/download-cli/bin/yuna-download.js',
);

/** CLI 执行结果 */
interface CliRunResult {
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
  /** 退出码 */
  code: number | null;
}

// 执行真实 CLI 进程
function runCli(
  args: string[],
  env: NodeJS.ProcessEnv,
  cwd: string,
): Promise<CliRunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_PATH, ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('CLI 执行超时'));
    }, 20000);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code });
    });
  });
}

// 创建 CLI 隔离环境
function createEnv(home: string, token?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
  };
  if (token) {
    env.YUNA_DOWNLOAD_TOKEN = token;
  } else {
    delete env.YUNA_DOWNLOAD_TOKEN;
  }
  return env;
}

// 关闭测试服务
function closeServer(server: import('node:http').Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe('download CLI 与真实 Headless 服务', () => {
  it('远程模式提交 .torrent 并调用 MDXP download/add', async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), 'yuna-cli-home-'));
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-cli-data-'));
    const torrentPath = path.join(dataDir, 'demo.torrent');
    const content = 'd4:infod4:name4:demoe';
    writeFileSync(torrentPath, content);
    const harness = await startHarness();
    try {
      const result = await runCli(
        [
          'add',
          torrentPath,
          '--remote',
          '--protocol',
          'http',
          '--allow-insecure',
          '--host',
          '127.0.0.1',
          '--port',
          String(harness.port),
          '--json',
        ],
        createEnv(home, 'secret-token'),
        home,
      );
      expect(result.code).toBe(0);
      expect(result.stdout).toContain('0123456789abcdef');
      expect(harness.addTorrentTasks).toHaveBeenCalledWith(
        expect.objectContaining({
          torrent: Buffer.from(content).toString('base64'),
        }),
      );
    } finally {
      await closeServer(harness.server);
      rmSync(home, { recursive: true, force: true });
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('管理员通过 CLI 查看、批准与拒绝待处理配对', async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), 'yuna-cli-home-'));
    const store = createDeviceTokenStore(path.join(home, 'tokens.json'));
    store.load();
    const pairing = createPairingService({ store });
    const harness = await startHarness({}, {
      operatorToken: 'secret-token',
      deviceTokens: store,
      pairing,
    });
    try {
      const pending = pairing.request({ clientName: 'nas-cli' });
      const baseArgs = [
        '--remote',
        '--protocol',
        'http',
        '--allow-insecure',
        '--host',
        '127.0.0.1',
        '--port',
        String(harness.port),
      ];
      const list = await runCli(
        ['pair', 'pending', ...baseArgs, '--json'],
        createEnv(home, 'secret-token'),
        home,
      );
      expect(list.code).toBe(0);
      expect(JSON.parse(list.stdout).requests[0].requestId).toBe(
        pending.requestId,
      );

      const approve = await runCli(
        ['pair', 'approve', pending.requestId, ...baseArgs],
        createEnv(home, 'secret-token'),
        home,
      );
      expect(approve.code).toBe(0);
      expect(pairing.poll(pending.requestId).status).toBe('approved');

      const denied = pairing.request({ clientName: 'old-cli' });
      const deny = await runCli(
        ['pair', 'deny', denied.requestId, ...baseArgs],
        createEnv(home, 'secret-token'),
        home,
      );
      expect(deny.code).toBe(0);
      expect(pairing.poll(denied.requestId).status).toBe('denied');
    } finally {
      await closeServer(harness.server);
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('缺少管理员令牌时 CLI 返回认证失败', async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), 'yuna-cli-home-'));
    const store = createDeviceTokenStore(path.join(home, 'tokens.json'));
    store.load();
    const harness = await startHarness({}, {
      operatorToken: 'secret-token',
      deviceTokens: store,
      pairing: createPairingService({ store }),
    });
    try {
      const result = await runCli(
        [
          'pair',
          'pending',
          '--remote',
          '--protocol',
          'http',
          '--allow-insecure',
          '--host',
          '127.0.0.1',
          '--port',
          String(harness.port),
        ],
        createEnv(home),
        home,
      );
      expect(result.code).toBe(5);
      expect(result.stderr).toContain('UNAUTHORIZED');
    } finally {
      await closeServer(harness.server);
      rmSync(home, { recursive: true, force: true });
    }
  });
});
