/**
 * GPT-SoVITS 服务启动可观测性单测：stderr 落盘帮手与未就绪错误文案。
 *
 * @jest-environment node
 */

jest.mock('../gptsovitsSettings', () => ({
  getGptSovitsSettings: () => ({
    engineDir: '',
    dataDir: '',
    downloadBase: '',
    pythonPath: '',
    repoPath: '',
    serverScript: '',
    logPath: '',
    baseURL: 'http://127.0.0.1:9866',
    speed: 1,
    idleUnloadSec: 0,
    autoStart: false,
    autoDownload: false,
  }),
  resolveGptSovitsBaseUrl: () => 'http://127.0.0.1:9866',
  resolveGptSovitsDataDir: () => 'D:\\gptsovits\\data',
  resolveGptSovitsEngineDir: () => 'D:\\gptsovits\\engine',
  resolveGptSovitsPort: () => 9866,
}));

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { appendGptSovitsServerLog } from '../gptsovitsSpawnLog';
import { gptSovitsNotReadyError } from '../gptsovitsServer';

describe('appendGptSovitsServerLog', () => {
  /** 本用例独立临时目录 */
  const tmpDir = path.join(os.tmpdir(), `gsv-spawnlog-test-${Date.now()}`);

  it('追加写入指定日志文件', async () => {
    const logPath = path.join(tmpDir, 'a', 'server.log');
    await appendGptSovitsServerLog(logPath, 'first\n');
    await appendGptSovitsServerLog(logPath, Buffer.from('second\n'));
    const text = await fs.readFile(logPath, 'utf-8');
    expect(text).toBe('first\nsecond\n');
  });

  it('目录不存在时自动创建', async () => {
    const logPath = path.join(tmpDir, 'b', 'c', 'server.log');
    await appendGptSovitsServerLog(logPath, 'boot\n');
    await expect(fs.readFile(logPath, 'utf-8')).resolves.toBe('boot\n');
  });

  it('非法路径静默失败不抛错', async () => {
    // info Windows 保留设备名作目录必然写失败，用于验证静默路径
    await expect(
      appendGptSovitsServerLog('CON\\forbidden\\server.log', 'x'),
    ).resolves.toBeUndefined();
  });
});

describe('gptSovitsNotReadyError', () => {
  it('文案含未就绪提示与服务日志路径', () => {
    const error = gptSovitsNotReadyError();
    expect(error.message).toContain('合成服务未就绪');
    expect(error.message).toContain('D:\\gptsovits\\data\\server.log');
  });
});
