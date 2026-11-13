import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createAssumedCapabilities,
  createUnavailableCapabilities,
  decideBtActivation,
  decideHttpActivation,
} from '../activation';

describe('旧版迁移原地激活决策', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'legacy-activation-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('HTTP 目标与控制文件齐全时保留进度', async () => {
    const target = path.join(root, 'a.bin');
    await writeFile(target, 'payload');
    await writeFile(`${target}.aria2`, 'control');
    const decision = await decideHttpActivation({
      outputPath: target,
      capabilities: createAssumedCapabilities(),
    });
    expect(decision).toMatchObject({
      outcome: 'resume',
      reason: 'progress-retained',
      payloadPresent: true,
      controlPresent: true,
      controlUsable: true,
    });
  });

  it('HTTP 缺少控制文件时回退重新下载', async () => {
    const target = path.join(root, 'a.bin');
    await writeFile(target, 'payload');
    const decision = await decideHttpActivation({
      outputPath: target,
      capabilities: createAssumedCapabilities(),
    });
    expect(decision).toMatchObject({
      outcome: 'redownload',
      reason: 'fresh-download-required',
      payloadPresent: true,
      controlPresent: false,
    });
  });

  it('HTTP 控制文件为空时回退并需校验', async () => {
    const target = path.join(root, 'a.bin');
    await writeFile(target, 'payload');
    await writeFile(`${target}.aria2`, '');
    const decision = await decideHttpActivation({
      outputPath: target,
      capabilities: createAssumedCapabilities(),
    });
    expect(decision).toMatchObject({
      outcome: 'redownload',
      reason: 'verification-required',
      controlPresent: true,
      controlUsable: false,
    });
  });

  it('引擎不可用时标记不可激活', async () => {
    const target = path.join(root, 'a.bin');
    await writeFile(target, 'payload');
    await writeFile(`${target}.aria2`, 'control');
    const decision = await decideHttpActivation({
      outputPath: target,
      capabilities: createUnavailableCapabilities(),
    });
    expect(decision.outcome).toBe('unavailable');
    expect(decision.reason).toBe('activation-unavailable');
  });

  it('BT 目录与控制文件存在时恢复并需校验', async () => {
    const target = path.join(root, 'folder');
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, 'a.txt'), 'payload');
    await writeFile(`${target}.aria2`, 'control');
    const decision = await decideBtActivation({
      outputPath: target,
      multiFile: true,
      capabilities: createAssumedCapabilities(),
    });
    expect(decision).toMatchObject({
      outcome: 'resume',
      reason: 'verification-required',
      payloadPresent: true,
      controlPresent: true,
    });
  });

  it('BT 缺少控制文件时回退重新下载', async () => {
    const target = path.join(root, 'folder');
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, 'a.txt'), 'payload');
    const decision = await decideBtActivation({
      outputPath: target,
      multiFile: true,
      capabilities: createAssumedCapabilities(),
    });
    expect(decision).toMatchObject({
      outcome: 'redownload',
      reason: 'fresh-download-required',
      payloadPresent: true,
      controlPresent: false,
    });
  });
});
