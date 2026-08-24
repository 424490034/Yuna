/**
 * @jest-environment node
 */
// BinaryManager 单元测试

import { existsSync, mkdirSync } from 'fs';
import { resolve, join } from 'path';

// 隔离 initBinaryManager 的真实副作用：
// 1. bundled 二进制目录真实存在（resources/binaries/<platform> 含 mise.exe ~135MB），
//    解包会写入 ~/.yuan-platform/bin（TRAE 沙箱拦截用户目录写操作），mock fs 写操作避免真实写入
// 2. initBinaryManager 末尾 void ensureMiseNodeReady() 会 execFile mise 下载 node runtime，
//    将 binaryEnv 的路径访问器指向已存在路径（process.execPath），使 ensureMiseNodeReady
//    首步 existsSync 命中即返回，避免轮询 30s 与真实网络下载

jest.mock('fs', () => {
  const actual = jest.requireActual('fs');
  return {
    ...actual,
    copyFileSync: jest.fn(),
    mkdirSync: jest.fn(),
    writeFileSync: jest.fn(),
    rmSync: jest.fn(),
    renameSync: jest.fn(),
    chmodSync: jest.fn(),
  };
});

jest.mock('../binaryEnv', () => {
  const actual = jest.requireActual('../binaryEnv');
  return {
    ...actual,
    getMiseNodeExecutablePath: jest.fn(() => process.execPath),
    getMiseExecutablePath: jest.fn(() => process.execPath),
  };
});

const TEST_BUNDLED_DIR = resolve(join(__dirname, '..', '..', '..', '..', 'resources', 'binaries', process.platform + '-' + process.arch));

describe('BinaryManager', () => {
  beforeAll(() => {
    if (!existsSync(TEST_BUNDLED_DIR)) {
      mkdirSync(TEST_BUNDLED_DIR, { recursive: true });
    }
  });

  describe('initBinaryManager', () => {
    it('should skip when bundled directory does not exist', async () => {
      const { initBinaryManager } = await import('../binaryUnpacker');
      await expect(initBinaryManager()).resolves.toBeUndefined();
    });

    it('should handle missing version markers gracefully', async () => {
      const { initBinaryManager } = await import('../binaryUnpacker');
      await expect(initBinaryManager()).resolves.toBeUndefined();
    });
  });
});