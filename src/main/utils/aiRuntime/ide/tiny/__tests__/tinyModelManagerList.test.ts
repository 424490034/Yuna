/**
 * @jest-environment node
 */
/**
 * Tiny 模型管理器列表测试：空缓存根、就绪/损坏/超限条目、磁盘占用与临时目录过滤。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { computeTinyModelDiskUsage, listTinyModelVersions } from '../tinyModelManagerCore';
import {
  writeCorruptManagerVersion,
  writeManagerVersion,
  writeOversizeManagerVersion,
  writeStaleManagerDir,
} from './helpers/tinyModelManagerFixtures';

/** 测试模型键 */
const MODEL_KEY = 'lfm2.5-230m';

/** 临时根目录 */
let tempRoot = '';

/** 缓存根 */
let cacheRoot = '';

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-manager-list-'));
  cacheRoot = path.join(tempRoot, 'cache');
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('空缓存根返回空列表与零占用', () => {
  /** 列表结果 */
  const result = listTinyModelVersions({ cacheRoot });

  expect(result.entries).toEqual([]);
  expect(result.totalDiskBytes).toBe(0);
  expect(result.readyCount).toBe(0);
  expect(result.corruptCount).toBe(0);
});

it('列出就绪、损坏与超限版本并跳过残留临时目录', () => {
  /** 合法版本目录 */
  const readyDir = writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '1.0.0' });
  writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '1.0.1' });
  writeCorruptManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '2.0.0' });
  writeOversizeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '3.0.0' });
  /** 模型目录 */
  const modelDir = path.join(cacheRoot, MODEL_KEY);
  writeStaleManagerDir({ modelDir, name: '.staging-1.0.0-abc' });
  writeStaleManagerDir({ modelDir, name: '1.0.0.bak-abc' });

  /** 列表结果 */
  const result = listTinyModelVersions({ cacheRoot });

  expect(result.entries).toHaveLength(4);
  expect(result.readyCount).toBe(2);
  expect(result.corruptCount).toBe(1);
  expect(result.entries.some((entry) => entry.version.startsWith('.staging-'))).toBe(false);
  expect(result.entries.some((entry) => entry.version.includes('.bak-'))).toBe(false);
  expect(result.entries.find((entry) => entry.version === '1.0.0')?.status).toBe('ready');
  expect(result.entries.find((entry) => entry.version === '2.0.0')?.status).toBe('corrupt');
  expect(result.entries.find((entry) => entry.version === '3.0.0')?.status).toBe('oversize');
  expect(result.entries.find((entry) => entry.version === '1.0.0')?.diskBytes).toBeGreaterThan(0);
  expect(result.totalDiskBytes).toBe(
    result.entries.reduce((sum, entry) => sum + entry.diskBytes, 0),
  );
  expect(fs.existsSync(readyDir)).toBe(true);
});

it('磁盘占用按版本汇总并与列表总占用一致', () => {
  writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '1.0.0' });
  writeManagerVersion({ cacheRoot, modelKey: 'other-model', version: '0.1.0' });

  /** 磁盘占用结果 */
  const usage = computeTinyModelDiskUsage({ cacheRoot });
  /** 列表结果 */
  const listed = listTinyModelVersions({ cacheRoot });

  expect(usage.entries).toHaveLength(2);
  expect(usage.totalBytes).toBe(usage.entries.reduce((sum, entry) => sum + entry.bytes, 0));
  expect(usage.totalBytes).toBe(listed.totalDiskBytes);
});
