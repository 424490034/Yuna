/**
 * Filee 内置 CLI 路径探测测试
 * 覆盖：开发模式回退仓库 resources/filee、产物缺失返回 null
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// info 应用根目录（开发模式模拟为临时目录）
let mockAppPath = '';

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => mockAppPath,
    getPath: () => path.join(os.tmpdir(), 'yuna-filee-paths-test'),
  },
}));

jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { fileeBundledCliPath } from '../paths';

describe('fileeBundledCliPath（开发模式）', () => {
  // info 当前平台落位目录
  const platformDir = process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux';
  // info 当前架构落位目录
  const archDir = process.arch === 'arm64' ? 'arm64' : 'x64';
  // info 当前平台 CLI 文件名
  const cliName = process.platform === 'win32' ? 'filee-cli.exe' : 'filee-cli';

  beforeEach(() => {
    mockAppPath = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-filee-bundled-'));
  });

  afterEach(() => {
    fs.rmSync(mockAppPath, { recursive: true, force: true });
  });

  it('仓库存在内置产物时返回其路径', () => {
    const cliDir = path.join(mockAppPath, 'resources', 'filee', platformDir, archDir);
    fs.mkdirSync(cliDir, { recursive: true });
    const cliPath = path.join(cliDir, cliName);
    fs.writeFileSync(cliPath, 'stub');

    expect(fileeBundledCliPath()).toBe(cliPath);
  });

  it('仓库缺少内置产物时返回 null', () => {
    expect(fileeBundledCliPath()).toBeNull();
  });
});
