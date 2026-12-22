/**
 * OpenClaw 配置读取缓存测试：同文件未变化时复用缓存且返回克隆副本；
 * 文件内容更新（mtime/size 变化）后缓存失效并读到新配置；缺失文件空配置。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  readOpenClawConfigSnapshot,
  resetOpenClawConfigCoordinatorForTests,
} from '../config-delivery';

describe('config-delivery read cache', () => {
  let dir = '';
  let file = '';
  const originalConfigPath = process.env.OPENCLAW_CONFIG_PATH;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openclaw-config-cache-'));
    file = path.join(dir, 'openclaw.json');
    await fs.writeFile(file, "{ gateway: { mode: 'local' }, list: [1, 2, 3] }\n", 'utf8');
    process.env.OPENCLAW_CONFIG_PATH = file;
    resetOpenClawConfigCoordinatorForTests();
  });
  afterEach(async () => {
    resetOpenClawConfigCoordinatorForTests();
    if (originalConfigPath === undefined) delete process.env.OPENCLAW_CONFIG_PATH;
    else process.env.OPENCLAW_CONFIG_PATH = originalConfigPath;
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('未修改配置时返回等值但独立的副本（防调用方污染缓存）', async () => {
    const first = await readOpenClawConfigSnapshot();
    expect(first.exists).toBe(true);
    expect((first.config.gateway as Record<string, unknown>).mode).toBe('local');
    first.config.list = ['mutated'];
    const second = await readOpenClawConfigSnapshot();
    expect(second.config.list).toEqual([1, 2, 3]);
    expect(second.config).not.toBe(first.config);
  });

  it('文件 mtime/size 变化后缓存失效并读取新配置；文件删除后回退空配置', async () => {
    const first = await readOpenClawConfigSnapshot();
    expect(first.exists).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await fs.writeFile(file, "{ gateway: { mode: 'remote' }, extra: true }\n", 'utf8');
    const second = await readOpenClawConfigSnapshot();
    expect(second.exists).toBe(true);
    expect((second.config.gateway as Record<string, unknown>).mode).toBe('remote');
    expect(second.config.extra).toBe(true);
    await fs.unlink(file);
    const third = await readOpenClawConfigSnapshot();
    expect(third.exists).toBe(false);
    expect(third.config).toEqual({});
  });
});