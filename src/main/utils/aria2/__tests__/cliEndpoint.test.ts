import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  clearDownloadCliEndpointFile,
  resolveDownloadCliEndpointPath,
  writeDownloadCliEndpointFile,
} from '../cliEndpoint';

/** 创建临时 userData 目录 */
const createTempDir = (): string =>
  fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-cli-endpoint-'));

describe('cliEndpoint', () => {
  let userDataDir: string;

  beforeEach(() => {
    userDataDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  });

  it('写入端口、token、pid 与更新时间', () => {
    const now = Date.UTC(2026, 10, 13, 10, 0, 0);
    writeDownloadCliEndpointFile({
      userDataDir,
      port: 14520,
      token: 'secret-token',
      pid: 4321,
      now,
    });

    const file = resolveDownloadCliEndpointPath(userDataDir);
    const payload = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      port: number;
      token: string;
      pid: number;
      updatedAt: string;
    };
    expect(payload).toEqual({
      port: 14520,
      token: 'secret-token',
      pid: 4321,
      updatedAt: new Date(now).toISOString(),
    });
  });

  it('POSIX 下文件权限为 0600', () => {
    if (process.platform === 'win32') {
      return;
    }
    const file = resolveDownloadCliEndpointPath(userDataDir);
    writeDownloadCliEndpointFile({ userDataDir, port: 14520 });
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it('重复写入时重置权限并覆盖旧内容', () => {
    if (process.platform === 'win32') {
      return;
    }
    const file = resolveDownloadCliEndpointPath(userDataDir);
    writeDownloadCliEndpointFile({ userDataDir, port: 1111, token: 'old' });
    fs.chmodSync(file, 0o644);
    writeDownloadCliEndpointFile({ userDataDir, port: 2222, token: 'new' });

    const payload = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      port: number;
      token: string;
    };
    expect(payload.port).toBe(2222);
    expect(payload.token).toBe('new');
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it('清理后删除 endpoint 文件', () => {
    const file = resolveDownloadCliEndpointPath(userDataDir);
    writeDownloadCliEndpointFile({ userDataDir, port: 14520 });
    clearDownloadCliEndpointFile(userDataDir);
    expect(fs.existsSync(file)).toBe(false);
  });
});
