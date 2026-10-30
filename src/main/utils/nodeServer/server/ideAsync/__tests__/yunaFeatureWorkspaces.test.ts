/**
 * yunaFeatureWorkspaces 测试：固定工作区目录创建、白名单校验与缓存重置。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  YUNA_AI_FEATURES,
  ensureYunaAiWorkspaces,
  isYunaAiFeature,
  resetYunaAiWorkspacesCacheForTest,
  resolveYunaAiFeatureRoot,
  yunaAiRootPath,
} from '../yunaFeatureWorkspaces';

/** 临时主目录 */
let homeDir = '';

beforeAll(() => {
  homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-ai-ws-'));
});

beforeEach(() => {
  resetYunaAiWorkspacesCacheForTest();
  jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  fs.rmSync(homeDir, { recursive: true, force: true });
});

describe('yunaFeatureWorkspaces', () => {
  it('全局根为 <home>/yuna-ai', () => {
    expect(yunaAiRootPath()).toBe(path.resolve(path.join(homeDir, 'yuna-ai')));
  });

  it('ensure 自动创建四个抽屉工作区与 legacy 目录', () => {
    const workspaces = ensureYunaAiWorkspaces();
    expect(workspaces.root).toBe(path.resolve(path.join(homeDir, 'yuna-ai')));
    for (const feature of YUNA_AI_FEATURES) {
      expect(workspaces.features[feature]).toBe(path.join(workspaces.root, feature));
      expect(fs.statSync(workspaces.features[feature]).isDirectory()).toBe(true);
    }
    expect(fs.statSync(workspaces.legacy).isDirectory()).toBe(true);
  });

  it('resolve 命中白名单返回绝对路径，非法入口返回 null', () => {
    expect(resolveYunaAiFeatureRoot('terminal')).toBe(
      path.resolve(path.join(homeDir, 'yuna-ai', 'terminal')),
    );
    expect(resolveYunaAiFeatureRoot('unknown')).toBeNull();
    expect(resolveYunaAiFeatureRoot(undefined)).toBeNull();
  });

  it('isYunaAiFeature 仅接受四个入口', () => {
    for (const feature of YUNA_AI_FEATURES) {
      expect(isYunaAiFeature(feature)).toBe(true);
    }
    expect(isYunaAiFeature('legacy')).toBe(false);
    expect(isYunaAiFeature(1)).toBe(false);
  });

  it('重复调用返回同一缓存实例（幂等）', () => {
    const first = ensureYunaAiWorkspaces();
    const second = ensureYunaAiWorkspaces();
    expect(second).toBe(first);
  });
});
