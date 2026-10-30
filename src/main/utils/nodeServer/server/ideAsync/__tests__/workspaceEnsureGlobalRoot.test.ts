/**
 * workspace:ensureGlobalRoot 测试 — 全局默认工作区（用户主目录）兜底与幂等语义。
 *
 * 覆盖：无根无全局根时以主目录初始化快照并登记窗口、已有全局根直接复用不覆盖、
 * 已登记空窗口（显式关闭工作区）不被回填、已登记有根窗口返回自身根、重复调用不重复写快照与最近项、
 * 无窗口身份的 legacy 调用只写全局快照。
 */

import './helpers/messagePortPolyfill';

// info 隔离 workspaceSnapshot 的 electron-store 重依赖（与 workspaceReferenceActions.test 相同 mock 面）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-ensure-root-attachments'),
}));
jest.mock('../../../../aiRuntime/ide/chat/gitContextBlock', () => ({
  clearGitContextCacheForRoot: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/memory/memdir', () => ({
  buildMemoryEntrypoint: jest.fn(),
  MEMORY_DIR: '.yuna/memory',
  MEMORY_ENTRYPOINT_NAME: 'AGENTS.md',
  scanMemoryTopicFiles: jest.fn(() => []),
}));
jest.mock('../../../../aiRuntime/ide/chat/extractSkillsCore', () => ({
  migrateLegacyAutoSkillDirs: jest.fn(),
}));
jest.mock('../../../../aiRuntime/ide/chat/diskSkillsCompatCore', () => ({
  listDiskSkillsCompat: jest.fn(() => []),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  getYunaWindowSurfaceById: jest.fn(() => null),
  focusYunaWindowById: jest.fn(async () => false),
  createAsyncEditorWindow: jest.fn(() => 'created'),
  resolveYunaWindowHostId: jest.fn(() => null),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import workspaceRpc from '../workspaceRpc';
import {
  folderIdentityOf,
  readWorkspaceSnapshotV2,
  writeWorkspaceSnapshotV2,
  workspaceStore,
} from '../workspaceSnapshot';
import {
  clearWindowRootsForTest,
  readIdeRootForWindow,
  registerWindowRoot,
} from '../workspaceWindowRoots';
import { StoreStorageKey } from '../../../../../consts';
import { resetYunaAiWorkspacesCacheForTest } from '../yunaFeatureWorkspaces';

type Props = Parameters<typeof workspaceRpc>[0];

/** 构造 RPC 入参（缺省不带窗口身份走 legacy 全局语义） */
function makeProps(action: string, args: unknown[], winId = ''): Props {
  return {
    requestBody: { body: { action, args, ...(winId ? { yunaWinId: winId } : {}) } },
  } as unknown as Props;
}

/** 临时主目录（模拟跨平台 os.homedir() 返回值） */
let homeDir = '';

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-ensure-root-'));
  homeDir = path.join(base, 'home');
  await fs.mkdir(homeDir, { recursive: true });
});

beforeEach(() => {
  // info 每个用例从空注册表与空快照开始
  clearWindowRootsForTest();
  resetYunaAiWorkspacesCacheForTest();
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(path.dirname(homeDir), { recursive: true, force: true });
});

describe('workspace:ensureGlobalRoot 全局默认工作区', () => {
  it('未登记窗口且全局无根：以主目录初始化快照并登记本窗口', async () => {
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);

    const resp = await workspaceRpc(makeProps('workspace:ensureGlobalRoot', [], 'win-a'));

    const expectedRoot = path.resolve(path.join(homeDir, 'yuna-ai'));
    expect(resp.ok).toBe(true);
    expect(resp.root).toBe(expectedRoot);
    expect(resp.created).toBe(true);
    // info 快照写入根与 folder 身份（identity 按主目录派生）
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.root).toBe(expectedRoot);
    expect(snapshot.identity).toBe(folderIdentityOf(expectedRoot));
    // info 最近列表置顶该主目录
    expect(snapshot.recents[0]).toBe(expectedRoot);
    // info 调用窗口登记同一根，四入口与 IDE 窗口共享
    expect(readIdeRootForWindow('win-a')).toBe(expectedRoot);
  });

  it('全局已有根：直接复用现有根，不覆盖用户选择', async () => {
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
    const chosenRoot = path.resolve(path.join(homeDir, 'chosen-project'));
    const before = readWorkspaceSnapshotV2();
    writeWorkspaceSnapshotV2({
      ...before,
      root: chosenRoot,
      identity: folderIdentityOf(chosenRoot),
      recents: [chosenRoot],
    });

    const resp = await workspaceRpc(makeProps('workspace:ensureGlobalRoot', [], 'win-b'));

    expect(resp.ok).toBe(true);
    expect(resp.root).toBe(chosenRoot);
    expect(resp.created).toBe(false);
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.root).toBe(chosenRoot);
    expect(snapshot.identity).toBe(folderIdentityOf(chosenRoot));
    // info 未登记窗口复用全局根
    expect(readIdeRootForWindow('win-b')).toBe(chosenRoot);
  });

  it('已登记空根窗口（显式关闭工作区）不被回填', async () => {
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
    registerWindowRoot('win-closed', null);

    const resp = await workspaceRpc(makeProps('workspace:ensureGlobalRoot', [], 'win-closed'));

    expect(resp.ok).toBe(true);
    expect(resp.root).toBeNull();
    expect(resp.created).toBe(false);
    // info 保持该窗口为空，且不产生全局快照根
    expect(readIdeRootForWindow('win-closed')).toBeNull();
    expect(readWorkspaceSnapshotV2().root).toBeNull();
    expect(readWorkspaceSnapshotV2().recents).toEqual([]);
  });

  it('已登记有根窗口：返回自身根，不触碰全局快照', async () => {
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
    const windowRoot = path.resolve(path.join(homeDir, 'bound-project'));
    registerWindowRoot('win-bound', windowRoot);

    const resp = await workspaceRpc(makeProps('workspace:ensureGlobalRoot', [], 'win-bound'));

    expect(resp.ok).toBe(true);
    expect(resp.root).toBe(windowRoot);
    expect(resp.created).toBe(false);
    expect(readWorkspaceSnapshotV2().root).toBeNull();
    expect(readIdeRootForWindow('win-bound')).toBe(windowRoot);
  });

  it('重复调用幂等：不重复写快照与最近项', async () => {
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);

    const first = await workspaceRpc(makeProps('workspace:ensureGlobalRoot', [], 'win-c'));
    const afterFirst = readWorkspaceSnapshotV2();
    const second = await workspaceRpc(makeProps('workspace:ensureGlobalRoot', [], 'win-c'));
    const afterSecond = readWorkspaceSnapshotV2();

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.root).toBe(first.root);
    expect(afterSecond.recents).toEqual(afterFirst.recents);
    expect(afterSecond.recents).toHaveLength(1);
    expect(afterSecond.root).toBe(afterFirst.root);
    expect(afterSecond.identity).toBe(afterFirst.identity);
  });

  it('无窗口身份的 legacy 调用：只写全局快照，不登记窗口', async () => {
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);

    const resp = await workspaceRpc(makeProps('workspace:ensureGlobalRoot', []));

    const expectedRoot = path.resolve(path.join(homeDir, 'yuna-ai'));
    expect(resp.ok).toBe(true);
    expect(resp.root).toBe(expectedRoot);
    expect(readWorkspaceSnapshotV2().root).toBe(expectedRoot);
    expect(readIdeRootForWindow('')).toBe(expectedRoot);
  });

  it('旧默认根（用户主目录）自动升级为 yuna-ai', async () => {
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
    const oldHomeRoot = path.resolve(homeDir);
    const before = readWorkspaceSnapshotV2();
    writeWorkspaceSnapshotV2({
      ...before,
      root: oldHomeRoot,
      identity: folderIdentityOf(oldHomeRoot),
      recents: [oldHomeRoot],
    });
    // info 旧版已登记窗口根也是主目录
    registerWindowRoot('win-old', oldHomeRoot);

    const resp = await workspaceRpc(makeProps('workspace:ensureGlobalRoot', [], 'win-old'));

    const expectedRoot = path.resolve(path.join(homeDir, 'yuna-ai'));
    expect(resp.root).toBe(expectedRoot);
    expect(readWorkspaceSnapshotV2().root).toBe(expectedRoot);
    expect(readIdeRootForWindow('win-old')).toBe(expectedRoot);
  });

  it('workspace:resolveFeatureRoot 返回四个抽屉固定工作区并自动创建目录', async () => {
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
    const root = path.resolve(path.join(homeDir, 'yuna-ai'));
    for (const feature of ['edge', 'terminal', 'terminal-integration', 'wallpaper']) {
      const resp = await workspaceRpc(makeProps('workspace:resolveFeatureRoot', [feature], 'win-f'));
      expect(resp.ok).toBe(true);
      expect(resp.path).toBe(path.join(root, feature));
      await expect(fs.stat(String(resp.path))).resolves.toBeTruthy();
    }
    // info 非法入口拒绝
    const invalid = await workspaceRpc(makeProps('workspace:resolveFeatureRoot', ['unknown'], 'win-f'));
    expect(invalid.ok).toBe(false);
  });
});
