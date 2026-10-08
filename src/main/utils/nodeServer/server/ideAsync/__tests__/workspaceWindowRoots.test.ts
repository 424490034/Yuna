/**
 * workspaceWindowRoots 测试 — 窗口工作区根注册表与打开目标决策（窗口级隔离语义）。
 *
 * 覆盖：注册/注销/读取（显式空与未注册区分）、按窗口回落全局、身份键按窗口派生、
 * 按根/按文件查找持有窗口、打开工作区与打开文件目标决策、最近列表置顶、
 * folder 列表按窗口根组装、终端 cwd 按窗口根解析。
 */

import './helpers/messagePortPolyfill';

// info 隔离 workspaceSnapshot 的 electron-store 重依赖（与 workspaceIdentity.test 相同 mock 面）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-winroots-attachments'),
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StoreStorageKey } from '../../../../../consts';
import { workspaceStore, writeWorkspaceSnapshotV2 } from '../workspaceSnapshot';
import {
  registerWindowRoot,
  unregisterWindowRoot,
  readWindowRoot,
  readWindowRootEntryForCaller,
  readIdeRootForWindow,
  readIdeIdentityForWindow,
  setWindowSurfaceResolver,
  findWindowRootByPath,
  findWindowRootContainingFile,
  resolveWorkspaceOpenTarget,
  resolveFileOpenTarget,
  recordRecentPath,
  buildFoldersForWindowRoot,
  resolveTerminalCwdForWindow,
  clearWindowRootsForTest,
} from '../workspaceWindowRoots';
import { readWorkspaceSnapshotV2 } from '../workspaceSnapshot';

let base = '';

beforeAll(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-winroots-'));
});

afterEach(() => {
  clearWindowRootsForTest();
  setWindowSurfaceResolver(null);
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(base, { recursive: true, force: true });
});

/** 写入全局快照根（模拟 agent/host 窗口的全局工作区） */
function setGlobalRoot(root: string | null): void {
  const snapshot = readWorkspaceSnapshotV2();
  writeWorkspaceSnapshotV2({ ...snapshot, root, identity: root ? `folder:${root.replace(/\\/g, '/').toLowerCase()}` : null });
}

describe('窗口根注册表', () => {
  it('已注册窗口返回自身根；显式 null 与未注册语义区分', () => {
    registerWindowRoot('win-a', 'D:/work/proj-a');
    registerWindowRoot('win-b', null);
    // info 注册时 path.resolve 规范化（Windows 分隔符）
    expect(readWindowRoot('win-a')).toBe(path.resolve('D:/work/proj-a'));
    expect(readWindowRoot('win-b')).toBeNull();
    expect(readWindowRoot('win-unknown')).toBeUndefined();
  });

  it('readIdeRootForWindow：已注册用自身根（含空），未注册回落全局快照', () => {
    setGlobalRoot('D:/work/global-root');
    registerWindowRoot('win-a', 'D:/work/proj-a');
    registerWindowRoot('win-b', null);
    expect(readIdeRootForWindow('win-a')).toBe(path.resolve('D:/work/proj-a'));
    expect(readIdeRootForWindow('win-b')).toBeNull();
    expect(readIdeRootForWindow('win-unknown')).toBe('D:/work/global-root');
    expect(readIdeRootForWindow('')).toBe('D:/work/global-root');
  });

  it('readIdeIdentityForWindow：窗口根派生 folder 身份；configPath 派生 file 身份；未注册回落全局', () => {
    setGlobalRoot('D:/work/global-root');
    registerWindowRoot('win-a', 'D:/work/proj-a');
    registerWindowRoot('win-ws', 'D:/work/ws-main', 'D:/saved/team.yuna-workspace');
    expect(readIdeIdentityForWindow('win-a')).toBe('folder:d:/work/proj-a');
    expect(readIdeIdentityForWindow('win-ws')).toBe('file:d:/saved/team.yuna-workspace');
    expect(readIdeIdentityForWindow('win-unknown')).toBe('folder:d:/work/global-root');
  });

  it('注销后回落全局', () => {
    setGlobalRoot('D:/work/global-root');
    registerWindowRoot('win-a', 'D:/work/proj-a');
    unregisterWindowRoot('win-a');
    expect(readIdeRootForWindow('win-a')).toBe('D:/work/global-root');
  });
});

describe('按根与文件查找持有窗口', () => {
  it('findWindowRootByPath：大小写与斜杠归一匹配；未命中返回 null', () => {
    registerWindowRoot('win-a', 'D:\\Work\\Proj-A\\');
    expect(findWindowRootByPath('d:/work/proj-a')).toBe('win-a');
    expect(findWindowRootByPath('D:/Work/Proj-A')).toBe('win-a');
    expect(findWindowRootByPath('d:/work/other')).toBeNull();
  });

  it('findWindowRootContainingFile：路径包含判定；前缀相邻路径不误判', () => {
    registerWindowRoot('win-a', 'D:/work/proj-a');
    expect(findWindowRootContainingFile('D:/work/proj-a/src/index.ts')).toBe('win-a');
    expect(findWindowRootContainingFile('d:/work/proj-a/package.json')).toBe('win-a');
    // info 前缀相邻目录不误判：proj-abc 不是 proj-a 的子路径
    expect(findWindowRootContainingFile('d:/work/proj-abc/index.ts')).toBeNull();
  });
});

describe('resolveWorkspaceOpenTarget 打开工作区目标决策', () => {
  it('目标即调用方窗口根 → current', () => {
    registerWindowRoot('win-me', 'D:/work/proj-a');
    const d = resolveWorkspaceOpenTarget({
      targetAbs: 'D:/Work/Proj-A',
      callerWinId: 'win-me',
      callerRoot: 'D:/work/proj-a',
    });
    expect(d).toEqual({ action: 'current' });
  });

  it('目标被 editor 窗口持有 → focus 该窗口（holderSurfaceOf 显式查询）', () => {
    registerWindowRoot('win-other', 'D:/work/proj-b');
    const d = resolveWorkspaceOpenTarget({
      targetAbs: 'd:/work/proj-b',
      callerWinId: 'win-me',
      callerRoot: 'D:/work/proj-a',
      holderSurfaceOf: (winId) => (winId === 'win-other' ? 'editor' : null),
    });
    expect(d).toEqual({ action: 'focus', winId: 'win-other' });
  });

  it('目标被 host 窗口持有（surface=null）→ 共存打开（不得聚焦 host）', () => {
    registerWindowRoot('win-host', 'D:/work/proj-b');
    const d = resolveWorkspaceOpenTarget({
      targetAbs: 'd:/work/proj-b',
      callerWinId: 'win-editor',
      callerRoot: 'D:/work/proj-a',
      holderSurfaceOf: () => null,
    });
    expect(d).toEqual({ action: 'open' });
  });

  it('目标被 agent 窗口持有 → 共存打开（同项目 agent+editor 双开主场景，不聚焦打断）', () => {
    registerWindowRoot('win-agent', 'D:/work/proj-b');
    const d = resolveWorkspaceOpenTarget({
      targetAbs: 'd:/work/proj-b',
      callerWinId: 'win-editor',
      callerRoot: 'D:/work/proj-a',
      holderSurfaceOf: (winId) => (winId === 'win-agent' ? 'agent' : null),
    });
    expect(d).toEqual({ action: 'open' });
  });

  it('目标被其他 editor 窗口持有 → focus（holderSurfaceOf 查询生效）', () => {
    registerWindowRoot('win-editor-b', 'D:/work/proj-b');
    const d = resolveWorkspaceOpenTarget({
      targetAbs: 'd:/work/proj-b',
      callerWinId: 'win-editor-a',
      callerRoot: 'D:/work/proj-a',
      holderSurfaceOf: (winId) => (winId === 'win-editor-b' ? 'editor' : null),
    });
    expect(d).toEqual({ action: 'focus', winId: 'win-editor-b' });
  });

  it('目标未被任何窗口打开 → open（调用方自行挂载）', () => {
    registerWindowRoot('win-other', 'D:/work/proj-b');
    const d = resolveWorkspaceOpenTarget({
      targetAbs: 'd:/work/proj-c',
      callerWinId: 'win-me',
      callerRoot: null,
    });
    expect(d).toEqual({ action: 'open' });
  });

  it('未提供 holderSurfaceOf 时默认不聚焦（保守回落 open）', () => {
    registerWindowRoot('win-other', 'D:/work/proj-b');
    const d = resolveWorkspaceOpenTarget({
      targetAbs: 'd:/work/proj-b',
      callerWinId: 'win-me',
      callerRoot: 'D:/work/proj-a',
    });
    expect(d).toEqual({ action: 'open' });
  });

  it('调用方已注册空根（无项目）且目标未被持有 → open', () => {
    registerWindowRoot('win-me', null);
    const d = resolveWorkspaceOpenTarget({
      targetAbs: 'd:/work/proj-c',
      callerWinId: 'win-me',
      callerRoot: null,
    });
    expect(d).toEqual({ action: 'open' });
  });
});

describe('resolveFileOpenTarget 打开文件目标决策', () => {
  it('文件在调用方窗口项目内 → current + 相对路径', () => {
    registerWindowRoot('win-me', 'D:/work/proj-a');
    const d = resolveFileOpenTarget({
      fileAbs: 'D:/work/proj-a/src/index.ts',
      callerWinId: 'win-me',
      callerRoot: 'D:/work/proj-a',
    });
    expect(d).toEqual({ action: 'current', relPath: 'src/index.ts' });
  });

  it('文件属于其他窗口项目 → focus + 归属窗口与相对路径', () => {
    registerWindowRoot('win-other', 'D:/work/proj-b');
    const d = resolveFileOpenTarget({
      fileAbs: 'd:/work/proj-b/readme.md',
      callerWinId: 'win-me',
      callerRoot: 'D:/work/proj-a',
    });
    expect(d).toEqual({ action: 'focus', winId: 'win-other', relPath: 'readme.md' });
  });

  it('文件不属于任何窗口项目 → new（以父目录为项目根）', () => {
    const d = resolveFileOpenTarget({
      fileAbs: 'D:/standalone/notes.txt',
      callerWinId: 'win-me',
      callerRoot: null,
    });
    expect(d.action).toBe('new');
    expect(d.action === 'new' && d.projectRoot === path.resolve('D:/standalone')).toBe(true);
  });
});

describe('recordRecentPath 最近列表置顶', () => {
  it('按归一键去重置顶且不动 root/identity 等其他字段', () => {
    setGlobalRoot('D:/work/global-root');
    const before = readWorkspaceSnapshotV2();
    writeWorkspaceSnapshotV2({ ...before, recents: ['D:/work/old-1', 'D:/work/old-2'] });
    recordRecentPath('D:/work/old-2');
    recordRecentPath('D:/work/new-top');
    recordRecentPath('d:/work/old-2');
    const after = readWorkspaceSnapshotV2();
    expect(after.recents).toEqual([
      path.resolve('d:/work/old-2'),
      path.resolve('D:/work/new-top'),
      'D:/work/old-1',
    ]);
    expect(after.root).toBe('D:/work/global-root');
    expect(after.identity).toBe(before.identity);
  });
});

describe('buildFoldersForWindowRoot 按窗口根组装 folder 列表', () => {
  it('主项目=窗口根，参考记忆按窗口根身份键读取', () => {
    const snapshot = readWorkspaceSnapshotV2();
    const folders = buildFoldersForWindowRoot(snapshot, 'D:/work/proj-a');
    expect(folders).toHaveLength(1);
    expect(folders[0]).toMatchObject({ rootKey: 'main', kind: 'main', absPath: path.resolve('D:/work/proj-a') });
  });
});

describe('resolveTerminalCwdForWindow 终端 cwd 按窗口根解析', () => {
  it('空值缺省窗口根；未注册窗口回落全局根；绝对路径直通；相对路径拼接窗口根', () => {
    setGlobalRoot('D:/work/global-root');
    registerWindowRoot('win-a', 'D:/work/proj-a');
    expect(resolveTerminalCwdForWindow('', 'win-a')).toBe(path.resolve('D:/work/proj-a'));
    expect(resolveTerminalCwdForWindow('', 'win-unknown')).toBe('D:/work/global-root');
    expect(resolveTerminalCwdForWindow('D:/abs/path', 'win-a')).toBe('D:/abs/path');
    expect(resolveTerminalCwdForWindow('src', 'win-a')).toBe(path.join(path.resolve('D:/work/proj-a'), 'src'));
  });
});

describe('editor surface 存量为未登记根窗口（不回落全局快照）', () => {
  it('未注册 editor surface：根/身份/条目按显式空处理，其余未注册窗口仍回落全局', () => {
    setGlobalRoot('D:/work/global-root');
    setWindowSurfaceResolver((winId) => (winId === 'win-orphan-editor' ? 'editor' : null));
    expect(readIdeRootForWindow('win-orphan-editor')).toBeNull();
    expect(readIdeIdentityForWindow('win-orphan-editor')).toBeNull();
    expect(readWindowRootEntryForCaller('win-orphan-editor')).toEqual({ root: null, configPath: null });
    // info agent/host 等非 editor 未注册窗口保持回落全局（存量语义不变）
    expect(readIdeRootForWindow('win-unknown')).toBe('D:/work/global-root');
    expect(readIdeIdentityForWindow('win-unknown')).toBe('folder:d:/work/global-root');
    expect(readWindowRootEntryForCaller('win-unknown')).toBeUndefined();
  });

  it('已注册 editor 窗口（含显式空根）不受 surface 兜底影响', () => {
    setGlobalRoot('D:/work/global-root');
    setWindowSurfaceResolver(() => 'editor');
    registerWindowRoot('win-editor-a', 'D:/work/proj-a');
    registerWindowRoot('win-editor-empty', null);
    expect(readIdeRootForWindow('win-editor-a')).toBe(path.resolve('D:/work/proj-a'));
    expect(readIdeRootForWindow('win-editor-empty')).toBeNull();
    expect(readIdeIdentityForWindow('win-editor-a')).toBe('folder:d:/work/proj-a');
  });
});

describe('目录挂载窗口身份不跟随全局升级', () => {
  it('全局身份为 untitled/file 形态且同根时，窗口身份仍为自身 folder 身份', () => {
    // info 全局同根但身份已被 agent 侧升级为 untitled 临时文件
    writeWorkspaceSnapshotV2({
      root: 'D:/work/shared',
      recents: [],
      refsByProject: {},
      untitledConfigPath: 'D:/tmp/x.yuna-workspace',
      identity: 'untitled:d:/tmp/x.yuna-workspace',
    });
    registerWindowRoot('win-editor-shared', 'D:/work/shared');
    expect(readIdeIdentityForWindow('win-editor-shared')).toBe('folder:d:/work/shared');
    // info 未注册窗口仍回落全局升级身份（窗口级隔离仅作用于已注册窗口）
    expect(readIdeIdentityForWindow('win-unknown')).toBe('untitled:d:/tmp/x.yuna-workspace');
  });
});
