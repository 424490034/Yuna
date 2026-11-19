/**
 * @jest-environment node
 */
/**
 * Tiny 模型管理器计划测试：就绪跳过、安装、升级、重装、超限阻断与默认离线。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createTinyModelPlan, TINY_MODEL_MANAGER_NETWORK_ENABLED } from '../tinyModelManagerCore';
import {
  writeCorruptManagerVersion,
  writeManagerVersion,
  writeOversizeManagerVersion,
} from './helpers/tinyModelManagerFixtures';

/** 测试模型键 */
const MODEL_KEY = 'lfm2.5-230m';

/** 临时根目录 */
let tempRoot = '';

/** 缓存根 */
let cacheRoot = '';

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-manager-plan-'));
  cacheRoot = path.join(tempRoot, 'cache');
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('目标版本就绪时计划为不下载且默认不联网', () => {
  writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '1.0.0' });

  /** 计划结果 */
  const plan = createTinyModelPlan({ cacheRoot, modelKey: MODEL_KEY, targetVersion: '1.0.0' });

  expect(plan.action).toBe('none');
  expect(plan.needsDownload).toBe(false);
  expect(plan.networkRequired).toBe(false);
  expect(plan.networkEnabled).toBe(false);
  expect(TINY_MODEL_MANAGER_NETWORK_ENABLED).toBe(false);
  expect(plan.installedVersions).toEqual(['1.0.0']);
});

it('存在旧版本时目标缺失生成升级计划', () => {
  writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '1.0.0' });

  /** 计划结果 */
  const plan = createTinyModelPlan({ cacheRoot, modelKey: MODEL_KEY, targetVersion: '2.0.0' });

  expect(plan.action).toBe('upgrade');
  expect(plan.upgradeFrom).toBe('1.0.0');
  expect(plan.targetStatus).toBe('missing');
  expect(plan.needsDownload).toBe(true);
  expect(plan.networkRequired).toBe(true);
  expect(plan.networkEnabled).toBe(false);
  expect(plan.reason).toContain('1.0.0');
});

it('无任何旧版本时目标缺失生成安装计划', () => {
  /** 计划结果 */
  const plan = createTinyModelPlan({ cacheRoot, modelKey: MODEL_KEY, targetVersion: '1.0.0' });

  expect(plan.action).toBe('install');
  expect(plan.upgradeFrom).toBeNull();
  expect(plan.needsDownload).toBe(true);
  expect(plan.target).toBeNull();
});

it('目标版本损坏且无其他就绪版本时生成重装计划', () => {
  writeCorruptManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '1.0.0' });

  /** 计划结果 */
  const plan = createTinyModelPlan({ cacheRoot, modelKey: MODEL_KEY, targetVersion: '1.0.0' });

  expect(plan.action).toBe('reinstall');
  expect(plan.targetStatus).toBe('corrupt');
  expect(plan.needsDownload).toBe(true);
  expect(plan.reason).toContain('重新下载');
});

it('目标版本超限时阻断且不再要求下载', () => {
  writeOversizeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '3.0.0' });

  /** 计划结果 */
  const plan = createTinyModelPlan({ cacheRoot, modelKey: MODEL_KEY, targetVersion: '3.0.0' });

  expect(plan.action).toBe('blocked');
  expect(plan.targetStatus).toBe('oversize');
  expect(plan.needsDownload).toBe(false);
  expect(plan.networkRequired).toBe(false);
  expect(plan.reason).toBeTruthy();
});
