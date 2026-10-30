/**
 * workspaceWindowRoots 测试 — 窗口工作区根注册表与打开目标决策（窗口级隔离语义）。
 *
 * 覆盖：注册/注销/读取（显式空与未登记区分）、有窗口身份未登记按空工作区（无身份才回落全局）、身份键按窗口派生、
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
  registerWindowRootIfVacant,
  unregisterWindowRoot,
  readWindowRoot,
  readWindowRootEntryForCaller,
  readIdeRootForWindow,
  readIdeIdentityForWindow,
  readInheritedWorkspaceSeed,
  findWindowRootByPath,
  findWindowRootContainingFile,
  hasOtherWindowHoldingIdentity,
  markPlatformWindow,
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

  it('readIdeRootForWindow：已登记用自身根（含空）；有窗口身份未登记按空工作区；无身份才回落全局', () => {
    setGlobalRoot('D:/work/global-root');
    registerWindowRoot('win-a', 'D:/work/proj-a');
    registerWindowRoot('win-b', null);
    expect(readIdeRootForWindow('win-a')).toBe(path.resolve('D:/work/proj-a'));
    expect(readIdeRootForWindow('win-b')).toBeNull();
    // info 有窗口身份但未登记：按空工作区处理，不回落全局快照
    expect(readIdeRootForWindow('win-unknown')).toBeNull();
    // info 无窗口身份：legacy 回落全局快照
    expect(readIdeRootForWindow('')).toBe('D:/work/global-root');
  });

  it('readIdeIdentityForWindow：窗口根派生 folder 身份；configPath 派生 file 身份；未登记返回空、无身份回落全局', () => {
    setGlobalRoot('D:/work/global-root');
    registerWindowRoot('win-a', 'D:/work/proj-a');
    registerWindowRoot('win-ws', 'D:/work/ws-main', 'D:/saved/team.yuna-workspace');
    expect(readIdeIdentityForWindow('win-a')).toBe('folder:d:/work/proj-a');
    expect(readIdeIdentityForWindow('win-ws')).toBe('file:d:/saved/team.yuna-workspace');
    // info 有窗口身份但未登记：返回空身份（不回落全局）
    expect(readIdeIdentityForWindow('win-unknown')).toBeNull();
    // info 无窗口身份：legacy 回落全局身份
    expect(readIdeIdentityForWindow('')).toBe('folder:d:/work/global-root');
  });

  it('注销后按空工作区（不回退到全局快照）', () => {
    setGlobalRoot('D:/work/global-root');
    registerWindowRoot('win-a', 'D:/work/proj-a');
    unregisterWindowRoot('win-a');
    expect(readIdeRootForWindow('win-a')).toBeNull();
  });

  it('readInheritedWorkspaceSeed：组合工作区文件优先、其次目录根、无工作区返回 null', () => {
    registerWindowRoot('win-dir', 'D:/work/proj-a');
    registerWindowRoot('win-file', 'D:/work/ws-main', 'D:/saved/team.yuna-workspace');
    registerWindowRoot('win-empty', null);
    // info 目录挂载：以规范化目录根为种子
    expect(readInheritedWorkspaceSeed('win-dir')).toEqual({
      projectPath: path.resolve('D:/work/proj-a'),
    });
    // info 组合工作区文件挂载：文件路径优先（继承后可一并恢复参考项目）
    expect(readInheritedWorkspaceSeed('win-file')).toEqual({
      projectPath: 'D:/saved/team.yuna-workspace',
    });
    // info 空根 / 未登记 / 无窗口身份：无种子（调用方按空态处理）
    expect(readInheritedWorkspaceSeed('win-empty')).toBeNull();
    expect(readInheritedWorkspaceSeed('win-unknown')).toBeNull();
    expect(readInheritedWorkspaceSeed('')).toBeNull();
    expect(readInheritedWorkspaceSeed(undefined)).toBeNull();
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
  it('空值缺省窗口根；有窗口身份未登记返回空；无身份回落全局根；绝对路径直通；相对路径拼接窗口根', () => {
    setGlobalRoot('D:/work/global-root');
    registerWindowRoot('win-a', 'D:/work/proj-a');
    expect(resolveTerminalCwdForWindow('', 'win-a')).toBe(path.resolve('D:/work/proj-a'));
    // info 有窗口身份但未登记：无窗口根可用（不回落全局）
    expect(resolveTerminalCwdForWindow('', 'win-unknown')).toBeNull();
    // info 无窗口身份：回落全局根
    expect(resolveTerminalCwdForWindow('', '')).toBe('D:/work/global-root');
    expect(resolveTerminalCwdForWindow('D:/abs/path', 'win-a')).toBe('D:/abs/path');
    expect(resolveTerminalCwdForWindow('src', 'win-a')).toBe(path.join(path.resolve('D:/work/proj-a'), 'src'));
  });
});

describe('未登记窗口统一按空工作区处理（不回落全局快照）', () => {
  it('有窗口身份但未登记：根/身份/条目均为空，不回落全局', () => {
    setGlobalRoot('D:/work/global-root');
    expect(readIdeRootForWindow('win-unknown')).toBeNull();
    expect(readIdeIdentityForWindow('win-unknown')).toBeNull();
    expect(readWindowRootEntryForCaller('win-unknown')).toEqual({ root: null, configPath: null });
    // info 无窗口身份：legacy 回落全局
    expect(readIdeRootForWindow('')).toBe('D:/work/global-root');
    expect(readWindowRootEntryForCaller('')).toBeUndefined();
  });

  it('已登记窗口（含显式空根）按自身条目解析', () => {
    setGlobalRoot('D:/work/global-root');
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
    // info 有窗口数据的未登记，跟随全局快照数据，返回空
    expect(readIdeIdentityForWindow('win-unknown')).toBeNull();
  });
});

describe('平台窗口不作为工作区业主', () => {
  it('路径/文件/身份业主查询排除平台窗口，但身份解析保留', () => {
    registerWindowRoot('win-platform', 'D:/work/proj-a');
    markPlatformWindow('win-platform');

    // info 平台窗口不参与打开/聚焦判定
    expect(findWindowRootByPath('D:/work/proj-a')).toBeNull();
    expect(findWindowRootContainingFile('D:/work/proj-a/src/a.ts')).toBeNull();
    expect(hasOtherWindowHoldingIdentity('folder:d:/work/proj-a', 'win-other')).toBe(false);
    // info 身份解析仍可用（threads/workspace RPC 依赖）
    expect(readIdeIdentityForWindow('win-platform')).toBe('folder:d:/work/proj-a');

    // info 普通窗口仍可被业主查询命中
    registerWindowRoot('win-editor', 'D:/work/proj-a');
    expect(findWindowRootByPath('D:/work/proj-a')).toBe('win-editor');
  });
});

describe('建会根登记护栏 registerWindowRootIfVacant', () => {
  it('未登记窗口：登记并生效', () => {
    expect(registerWindowRootIfVacant('win-t1', 'D:/work/proj')).toBe('registered');
    expect(readWindowRoot('win-t1')).toBe(path.resolve('D:/work/proj'));
  });

  it('显式空根窗口（blank 态）：登记并生效', () => {
    registerWindowRoot('win-t2', null);
    expect(registerWindowRootIfVacant('win-t2', 'D:/work/proj')).toBe('registered');
    expect(readWindowRoot('win-t2')).toBe(path.resolve('D:/work/proj'));
  });

  it('同根幂等：保留既有注册形态（载体 configPath 不被抹除）', () => {
    registerWindowRoot('win-t3', 'D:/work/proj', 'C:/u/workspaces/1.yuna-workspace');
    expect(registerWindowRootIfVacant('win-t3', path.resolve('D:/work/proj'))).toBe('idempotent');
    const entry = readWindowRootEntryForCaller('win-t3');
    expect(entry?.configPath).toBe('C:/u/workspaces/1.yuna-workspace');
    expect(entry?.root).toBe(path.resolve('D:/work/proj'));
  });

  it('异根拒绝：窗口条目不变（载体身份不被目录 cwd 覆盖）', () => {
    registerWindowRoot('win-t4', 'D:/work/proj', 'C:/u/workspaces/1.yuna-workspace');
    expect(registerWindowRootIfVacant('win-t4', 'D:/work/other')).toBe('rejected');
    const entry = readWindowRootEntryForCaller('win-t4');
    expect(entry?.root).toBe(path.resolve('D:/work/proj'));
    expect(entry?.configPath).toBe('C:/u/workspaces/1.yuna-workspace');
    // info 身份键仍是载体文件身份（untitled 前缀），历史会话不漂移
    expect(readIdeIdentityForWindow('win-t4')).toBe('untitled:c:/u/workspaces/1.yuna-workspace');
  });

  it('大小写与斜杠归一后同根按幂等处理', () => {
    registerWindowRoot('win-t5', 'D:/Work/Proj');
    expect(registerWindowRootIfVacant('win-t5', 'D:/WORK/PROJ/')).toBe('idempotent');
  });
});
