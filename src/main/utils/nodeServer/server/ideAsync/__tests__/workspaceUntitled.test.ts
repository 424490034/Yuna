/**
 * workspaceRpc untitled 组合工作区 action 集成测试。
 *
 * 覆盖：createUntitled（临时文件落盘 + 快照标记）、saveUntitled（相对路径改写 + recents + untitled 清除）、
 * discardUntitled（临时文件删除）、openWorkspaceFile（文件内容优先组装 folders + 相对解析还原）。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info 必须先于 workspaceRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

// info 隔离重依赖链（与 workspaceFsRootKey.test 相同的 mock 面；electron mock 的 app.getPath 返回 /tmp）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-untitled-test-attachments'),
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
  // info 窗口级工作区隔离新增通道（本套件无独立窗口语义，统一空实现）
  getYunaWindowSurfaceById: jest.fn(() => null),
  focusYunaWindowById: jest.fn(async () => false),
  createAsyncEditorWindow: jest.fn(() => 'created'),
  resolveYunaWindowHostId: jest.fn(() => null),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import fsSync from 'node:fs';
import electron from 'electron';
import workspaceRpc, { registerIdentityMigrationSink } from '../workspaceRpc';
import {
  workspaceStore,
  readWorkspaceSnapshotV2,
  writeWorkspaceSnapshotV2,
} from '../workspaceSnapshot';
import {
  readWindowRootEntry,
  registerWindowRoot,
  unregisterWindowRoot,
} from '../workspaceWindowRoots';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

/** 路径 → folder/身份键归一形（与主进程 normRootKey 同形） */
function normKeyOf(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

let base = '';
let mainRoot = '';
let refRoot = '';

/** 构造 RPC 入参（缺省不带窗口身份走 legacy 全局语义；窗口级用例显式传入已注册 winId） */
function makeProps(action: string, args: unknown[], winId = ''): Props {
  return {
    requestBody: { body: { action, args, ...(winId ? { yunaWinId: winId } : {}) } },
  } as unknown as Props;
}

beforeAll(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-untitled-'));
  mainRoot = path.join(base, 'main');
  refRoot = path.join(base, 'ref');
  await fs.mkdir(mainRoot, { recursive: true });
  await fs.mkdir(refRoot, { recursive: true });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(base, { recursive: true, force: true });
});

describe('untitled 组合工作区生命周期', () => {
  it('createUntitled：写临时文件并登记快照', async () => {
    const r = await workspaceRpc(makeProps('workspace:createUntitled', [[mainRoot, refRoot]]));
    expect(r.ok).toBe(true);
    const configPath = r.configPath as string;
    expect(fsSync.existsSync(configPath)).toBe(true);
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.untitledConfigPath).toBe(configPath);
    expect(snapshot.root).toBe(path.resolve(mainRoot));
    // info 临时工作区须进最近列表：未命名组合工作区无其他 UI 入口，不收录则重启后找不回
    expect(snapshot.recents).toContain(configPath);
    // info 临时文件为绝对路径形态
    const content = JSON.parse(await fs.readFile(configPath, 'utf-8')) as {
      folders: Array<{ path: string }>;
    };
    expect(content.folders.map((f) => path.resolve(f.path))).toEqual([
      path.resolve(mainRoot),
      path.resolve(refRoot),
    ]);
  });

  it('createUntitled：目录不存在 / 空数组拒绝', async () => {
    const missing = await workspaceRpc(
      makeProps('workspace:createUntitled', [[path.join(base, 'ghost')]]),
    );
    expect(missing).toMatchObject({ ok: false, error: 'path-not-found' });
    const empty = await workspaceRpc(makeProps('workspace:createUntitled', [[]]));
    expect(empty).toMatchObject({ ok: false, error: 'invalid-folders' });
  });

  it('saveUntitled：默认主项目父目录，相对路径改写 + recents 收录 + untitled 清除', async () => {
    const r = await workspaceRpc(makeProps('workspace:saveUntitled', ['']));
    expect(r.ok).toBe(true);
    const savedPath = r.configPath as string;
    expect(savedPath).toBe(path.join(path.dirname(mainRoot), `${path.basename(mainRoot)}.yuna-workspace`));
    const content = JSON.parse(await fs.readFile(savedPath, 'utf-8')) as {
      folders: Array<{ path: string; name?: string }>;
    };
    // info 主项目写相对父目录路径（"main"）；参考项目为同盘符相对路径
    expect(content.folders[0]).toEqual({
      path: path.basename(mainRoot),
      name: path.basename(mainRoot),
    });
    // info 保存时参考记忆按 untitled 身份键取（saveUntitled 读当前身份键下的记忆）
    expect(content.folders[1].path).toBe(path.basename(refRoot));
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.untitledConfigPath).toBeNull();
    // info 身份迁移到 file 键：refs 记忆随保存搬到 file:<savedPath>
    const identityKey = `file:${savedPath.replace(/\\/g, '/').toLowerCase()}`;
    expect(snapshot.identity).toBe(identityKey);
    expect(snapshot.refsByProject[identityKey]).toEqual([path.resolve(refRoot)]);
  });

  it('saveUntitled：非 .yuna-workspace 扩展名拒绝', async () => {
    const r = await workspaceRpc(makeProps('workspace:saveUntitled', [path.join(base, 'bad.json')]));
    expect(r).toMatchObject({ ok: false, error: 'invalid-workspace-file-ext' });
  });

  it('openWorkspaceFile：文件内容优先组装 folders，相对路径还原', async () => {
    const wsFile = path.join(base, 'combo.yuna-workspace');
    await fs.writeFile(
      wsFile,
      JSON.stringify({
        folders: [{ path: '.', name: path.basename(refRoot) }, { path: './ref' }],
      }),
      'utf-8',
    );
    // info 基准目录为 base："." 指向 base，但主项目校验要求目录存在——base 本身存在，通过
    const r = await workspaceRpc(makeProps('workspace:openWorkspaceFile', [wsFile]));
    expect(r.ok).toBe(true);
    expect(r.root).toBe(path.resolve(base));
    // info path 与 root 同值：渲染层统一按 r.path 消费（目录/文件挂载响应形状一致）
    expect(r.path).toBe(path.resolve(base));
    const snapshot = readWorkspaceSnapshotV2();
    // info 打开 .yuna-workspace 文件 → file 身份键，refs 记忆挂该键下
    expect(snapshot.identity).toBe(`file:${wsFile.replace(/\\/g, '/').toLowerCase()}`);
    expect(snapshot.refsByProject[`file:${wsFile.replace(/\\/g, '/').toLowerCase()}`]).toEqual([
      path.resolve(refRoot),
    ]);
    expect(snapshot.recents).toContain(wsFile);
  });

  it('openWorkspaceFile：同身份重复打开幂等短路并回传 path', async () => {
    const wsFile = path.join(base, 'combo.yuna-workspace');
    // info 上一用例已挂载同身份工作区；重复打开应短路（不重写快照/recents）
    const r = await workspaceRpc(makeProps('workspace:openWorkspaceFile', [wsFile]));
    expect(r.ok).toBe(true);
    expect(r.alreadyOpen).toBe(true);
    expect(r.path).toBe(path.resolve(base));
  });

  it('openWorkspaceFile：损坏文件拒绝', async () => {
    const bad = path.join(base, 'broken.yuna-workspace');
    await fs.writeFile(bad, '{nope', 'utf-8');
    const r = await workspaceRpc(makeProps('workspace:openWorkspaceFile', [bad]));
    expect(r).toMatchObject({ ok: false, error: 'invalid-workspace-file' });
  });

  it('discardUntitled：删临时文件并清标记', async () => {
    // info 先造一个 untitled 态
    const cr = await workspaceRpc(makeProps('workspace:createUntitled', [[mainRoot, refRoot]]));
    const tempPath = cr.configPath as string;
    expect(fsSync.existsSync(tempPath)).toBe(true);
    const dr = await workspaceRpc(makeProps('workspace:discardUntitled', []));
    expect(dr.ok).toBe(true);
    expect(fsSync.existsSync(tempPath)).toBe(false);
    expect(readWorkspaceSnapshotV2().untitledConfigPath).toBeNull();
  });

  it('openPath 切到目录：原 untitled 临时工作区补入最近列表（保住入口）', async () => {
    // info 造 untitled 态：createUntitled 已把临时文件收录进 recents
    const cr = await workspaceRpc(makeProps('workspace:createUntitled', [[mainRoot, refRoot]]));
    const tempPath = cr.configPath as string;
    expect(readWorkspaceSnapshotV2().recents).toContain(tempPath);
    const other = path.join(base, 'other-dir');
    await fs.mkdir(other, { recursive: true });
    // info 切到普通目录：untitled 标记清除，但临时文件仍作入口留在最近列表
    const r = await workspaceRpc(makeProps('workspace:openPath', [other]));
    expect(r.ok).toBe(true);
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.untitledConfigPath).toBeNull();
    expect(snapshot.root).toBe(path.resolve(other));
    expect(snapshot.recents).toContain(tempPath);
    // info 临时文件本体未删（切走不删），条目可点回
    expect(fsSync.existsSync(tempPath)).toBe(true);
  });
});

describe('pickSaveUntitledPath 原生保存对话框', () => {
  // info 与 workspaceRpc 同口径引用（moduleNameMapper 单例）：直接改写 dialog.showSaveDialog
  const saveDialog = (electron as unknown as {
    dialog: { showSaveDialog: unknown };
  }).dialog;

  afterEach(() => {
    // info 还原 mock 默认行为（canceled），避免污染同文件后续用例
    (saveDialog as { showSaveDialog: unknown }).showSaveDialog = () =>
      Promise.resolve({ canceled: true, filePath: '' });
  });

  it('无工作区拒绝', async () => {
    // info 置空挂载态制造未挂载（保留 refs 记忆供后续用例，不 delete 清库）
    writeWorkspaceSnapshotV2({
      root: null,
      recents: [],
      refsByProject: readWorkspaceSnapshotV2().refsByProject,
      untitledConfigPath: null,
    });
    const r = await workspaceRpc(makeProps('workspace:pickSaveUntitledPath', []));
    expect(r).toMatchObject({ ok: false, error: 'no-workspace' });
  });

  it('对话框确认返回所选绝对路径', async () => {
    await workspaceRpc(makeProps('workspace:openPath', [mainRoot]));
    const target = path.join(base, 'picked.yuna-workspace');
    (saveDialog as { showSaveDialog: unknown }).showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath: target });
    const r = await workspaceRpc(makeProps('workspace:pickSaveUntitledPath', []));
    expect(r).toMatchObject({ ok: true, path: path.resolve(target) });
  });

  it('对话框取消返回 canceled', async () => {
    const r = await workspaceRpc(makeProps('workspace:pickSaveUntitledPath', []));
    expect(r).toMatchObject({ ok: false, canceled: true });
  });
});

describe('workspace:pickDirectory 纯选择语义', () => {
  // info 与 workspaceRpc 同口径引用（moduleNameMapper 单例）：直接改写 dialog.showOpenDialog
  const openDialog = (electron as unknown as {
    dialog: { showOpenDialog: unknown };
  }).dialog;

  afterEach(() => {
    (openDialog as { showOpenDialog: unknown }).showOpenDialog = () =>
      Promise.resolve({ canceled: true, filePaths: [] });
  });

  it('确认后仅返回路径，不改变 root 与 recents（无挂载副作用）', async () => {
    await workspaceRpc(makeProps('workspace:openPath', [mainRoot]));
    const before = readWorkspaceSnapshotV2();
    const target = path.join(base, 'just-pick');
    await fs.mkdir(target, { recursive: true });
    (openDialog as { showOpenDialog: unknown }).showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [target] });
    const r = await workspaceRpc(makeProps('workspace:pickDirectory', []));
    expect(r).toMatchObject({ ok: true, path: target });
    const after = readWorkspaceSnapshotV2();
    expect(after.root).toBe(before.root);
    expect(after.recents).toEqual(before.recents);
  });

  it('取消返回 canceled', async () => {
    const r = await workspaceRpc(makeProps('workspace:pickDirectory', []));
    expect(r).toMatchObject({ ok: false, canceled: true });
  });

  it('对照：pickFolder 确认后挂载为主项目（既有语义保护）', async () => {
    const target = path.join(base, 'mount-on-pick');
    await fs.mkdir(target, { recursive: true });
    (openDialog as { showOpenDialog: unknown }).showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [target] });
    const r = await workspaceRpc(makeProps('workspace:pickFolder', []));
    expect(r).toMatchObject({ ok: true, path: path.resolve(target) });
    expect(readWorkspaceSnapshotV2().root).toBe(path.resolve(target));
  });

  it('安装目录、其内部目录和包含安装目录的父目录都不能挂载为工作区', async () => {
    const previousInstallDir = process.env.YUNA_INSTALL_DIR;
    const installDir = path.join(base, 'install-root');
    const installChild = path.join(installDir, 'resources');
    await fs.mkdir(installChild, { recursive: true });
    process.env.YUNA_INSTALL_DIR = installDir;
    try {
      (openDialog as { showOpenDialog: unknown }).showOpenDialog = () =>
        Promise.resolve({ canceled: false, filePaths: [installDir] });
      expect(await workspaceRpc(makeProps('workspace:pickFolder', []))).toMatchObject({
        ok: false,
        error: 'workspace-in-install-dir',
      });
      expect(
        await workspaceRpc(makeProps('workspace:openPath', [installChild])),
      ).toMatchObject({ ok: false, error: 'workspace-in-install-dir' });
      expect(await workspaceRpc(makeProps('workspace:openPath', [base]))).toMatchObject({
        ok: false,
        error: 'workspace-contains-install-dir',
      });
    } finally {
      if (previousInstallDir === undefined) delete process.env.YUNA_INSTALL_DIR;
      else process.env.YUNA_INSTALL_DIR = previousInstallDir;
    }
  });
});

describe('listRecents 工作区文件身份保留', () => {
  it('保存的 .yuna-workspace 文件不被剪枝，响应拆分 paths 与 workspaceFiles', async () => {
    // info 前置：openWorkspaceFile 已把 wsFile 写入 recents（前一组用例）；再造一个目录条目
    await workspaceRpc(makeProps('workspace:openPath', [mainRoot]));
    const wsFile = path.join(base, 'combo.yuna-workspace');
    // info 确保文件条目在 recents（上面 openWorkspaceFile 用例已含；若被剪掉则手动补）
    const snap = readWorkspaceSnapshotV2();
    if (!snap.recents.includes(wsFile)) {
      const next = { ...snap, recents: [wsFile, ...snap.recents] };
      workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, next as unknown as Record<string, unknown>);
    }
    const r = await workspaceRpc(makeProps('workspace:listRecents', []));
    expect(r.ok).toBe(true);
    const paths = (r.paths ?? []) as string[];
    const wsFiles = (r.workspaceFiles ?? []) as string[];
    expect(paths).toContain(path.resolve(mainRoot));
    expect(wsFiles).toContain(wsFile);
    // info 目录条目与文件条目互不混入
    expect(paths.some((p) => p.endsWith('.yuna-workspace'))).toBe(false);
    // info 持久层未剪掉文件条目（再次读取仍在）
    const again = await workspaceRpc(makeProps('workspace:listRecents', []));
    expect(((again.workspaceFiles ?? []) as string[])).toContain(wsFile);
  });

  it('listRecents 返回 refsByPath（目录存在的参考记忆，键为身份键）', async () => {
    const r = await workspaceRpc(makeProps('workspace:listRecents', []));
    const refsByPath = (r.refsByPath ?? {}) as Record<string, string[]>;
    // info openWorkspaceFile 用例把 ref 挂在了 file:<wsFile> 身份键下
    const identityKey = `file:${path
      .join(base, 'combo.yuna-workspace')
      .replace(/\\/g, '/')
      .toLowerCase()}`;
    expect(refsByPath[identityKey]).toEqual([path.resolve(refRoot)]);
  });

  it('listRecents 剪掉已删除的 workspace 文件条目', async () => {
    const ghost = path.join(base, 'ghost.yuna-workspace');
    const snap = readWorkspaceSnapshotV2();
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      ...snap,
      recents: [ghost, ...snap.recents],
    } as unknown as Record<string, unknown>);
    const r = await workspaceRpc(makeProps('workspace:listRecents', []));
    expect(((r.workspaceFiles ?? []) as string[])).not.toContain(ghost);
  });

  it('listRecents 返回统一 MRU 序 recents 条目（kind 区分 folder/workspace）', async () => {
    // info 造两个目录 + 一个 ws 文件按 MRU 序写入 recents
    const dirA = path.join(base, 'mru-a');
    const dirB = path.join(base, 'mru-b');
    const wsMru = path.join(base, 'mru.yuna-workspace');
    await fs.mkdir(dirA, { recursive: true });
    await fs.mkdir(dirB, { recursive: true });
    await fs.writeFile(wsMru, JSON.stringify({ folders: [{ path: dirA }] }), 'utf-8');
    const snap = readWorkspaceSnapshotV2();
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      ...snap,
      recents: [wsMru, dirB, dirA],
    } as unknown as Record<string, unknown>);
    const r = await workspaceRpc(makeProps('workspace:listRecents', []));
    const list = (r.recents ?? []) as Array<{ path: string; kind: string }>;
    expect(list.map((e) => path.resolve(e.path))).toEqual([
      path.resolve(wsMru),
      path.resolve(dirB),
      path.resolve(dirA),
    ]);
    expect(list.map((e) => e.kind)).toEqual(['workspace', 'folder', 'folder']);
  });

  it('clearRecents 清空最近列表并持久化', async () => {
    const r0 = await workspaceRpc(makeProps('workspace:clearRecents', []));
    expect(r0.ok).toBe(true);
    expect(readWorkspaceSnapshotV2().recents).toEqual([]);
    const r = await workspaceRpc(makeProps('workspace:listRecents', []));
    expect(((r.recents ?? []) as unknown[])).toEqual([]);
  });

  it('removeRecent 支持 kind=workspace 文件条目移除（按路径精确匹配）', async () => {
    const dirA = path.join(base, 'mru-a');
    const wsMru = path.join(base, 'mru2.yuna-workspace');
    await fs.writeFile(wsMru, JSON.stringify({ folders: [{ path: dirA }] }), 'utf-8');
    const snap = readWorkspaceSnapshotV2();
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      ...snap,
      recents: [wsMru, dirA],
    } as unknown as Record<string, unknown>);
    const r = await workspaceRpc(makeProps('workspace:removeRecent', [wsMru]));
    expect(r.ok).toBe(true);
    expect(readWorkspaceSnapshotV2().recents).not.toContain(wsMru);
    expect(readWorkspaceSnapshotV2().recents).toContain(dirA);
  });

  it('openPath 对 .yuna-workspace 文件自动路由组合工作区语义', async () => {
    const wsFile = path.join(base, 'auto.yuna-workspace');
    await fs.writeFile(
      wsFile,
      JSON.stringify({ folders: [{ path: '.', name: 'auto-main' }, { path: './ref' }] }),
      'utf-8',
    );
    const r = await workspaceRpc(makeProps('workspace:openPath', [wsFile]));
    expect(r.ok).toBe(true);
    expect(r.root).toBe(path.resolve(base));
    expect(r.configPath).toBe(path.resolve(wsFile));
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.root).toBe(path.resolve(base));
    // info 打开 .yuna-workspace 文件 → file 身份键，refs 记忆挂该键下
    expect(snapshot.identity).toBe(`file:${wsFile.replace(/\\/g, '/').toLowerCase()}`);
    expect(snapshot.refsByProject[`file:${wsFile.replace(/\\/g, '/').toLowerCase()}`]).toEqual([
      path.resolve(refRoot),
    ]);
  });

  it('openPath 目录语义不受影响', async () => {
    const r = await workspaceRpc(makeProps('workspace:openPath', [refRoot]));
    expect(r.ok).toBe(true);
    expect(r.path).toBe(path.resolve(refRoot));
  });
});

describe('窗口级隔离：editor 窗口保存/丢弃组合工作区', () => {
  const winId = 'win-untitled-editor';
  /** 与全局工作区同根且无 configPath 的窗口（目录身份与全局 folder 身份重合，用于共享身份守卫） */
  const sharedWinId = 'win-shared-untitled';
  let winRoot = '';
  let winRef = '';
  /** 窗口挂载的 untitled 临时工作区文件（位于 .../workspaces/ 目录，isUntitledConfigPath 依赖该约定） */
  let winTempFile = '';

  beforeAll(async () => {
    winRoot = path.join(base, 'win-main');
    winRef = path.join(base, 'win-ref');
    winTempFile = path.join(base, 'workspaces', 'tmp-win.yuna-workspace');
    await fs.mkdir(winRoot, { recursive: true });
    await fs.mkdir(winRef, { recursive: true });
    await fs.mkdir(path.dirname(winTempFile), { recursive: true });
  });

  afterAll(() => {
    unregisterWindowRoot(winId);
    unregisterWindowRoot(sharedWinId);
  });

  it('saveUntitled：只切窗口挂载，全局 root/identity/untitled 态与其他工作区记忆不变', async () => {
    const globalIdentity = `folder:${normKeyOf(mainRoot)}`;
    writeWorkspaceSnapshotV2({
      root: mainRoot,
      recents: [mainRoot],
      refsByProject: {
        [globalIdentity]: [path.resolve(refRoot)],
        [`untitled:${normKeyOf(winTempFile)}`]: [path.resolve(winRef)],
      },
      untitledConfigPath: null,
      identity: globalIdentity,
    });
    await fs.writeFile(
      winTempFile,
      JSON.stringify({ folders: [{ path: winRoot }, { path: winRef }] }),
      'utf-8',
    );
    registerWindowRoot(winId, winRoot, winTempFile);

    const target = path.join(base, 'win-saved.yuna-workspace');
    const r = await workspaceRpc(makeProps('workspace:saveUntitled', [target], winId));
    expect(r).toMatchObject({ ok: true, configPath: path.resolve(target) });

    // info 落盘内容：主项目在首，参考项目随后
    const content = JSON.parse(await fs.readFile(target, 'utf-8')) as {
      folders: Array<{ path: string }>;
    };
    expect(content.folders).toHaveLength(2);

    const after = readWorkspaceSnapshotV2();
    // info 全局态保持原样（editor 窗口保存不得切换全局工作区）
    expect(after.root).toBe(path.resolve(mainRoot));
    expect(after.identity).toBe(globalIdentity);
    expect(after.refsByProject[globalIdentity]).toEqual([path.resolve(refRoot)]);
    // info 保存出的工作区文件进入全局最近列表（recents 为跨窗口共享）
    expect(after.recents).toContain(path.resolve(target));
    // info 窗口侧：refs 记忆迁移到已保存文件身份，窗口挂载切到该文件
    expect(after.refsByProject[`file:${normKeyOf(target)}`]).toEqual([path.resolve(winRef)]);
    expect(after.refsByProject[`untitled:${normKeyOf(winTempFile)}`]).toBeUndefined();
    expect(readWindowRootEntry(winId)?.configPath).toBe(path.resolve(target));
  });

  it('discardUntitled：只删窗口临时文件并回落目录身份，全局临时文件与 untitled 态不变', async () => {
    const globalTemp = path.join(base, 'workspaces', 'tmp-global.yuna-workspace');
    await fs.writeFile(globalTemp, JSON.stringify({ folders: [{ path: mainRoot }] }), 'utf-8');
    await fs.writeFile(
      winTempFile,
      JSON.stringify({ folders: [{ path: winRoot }, { path: winRef }] }),
      'utf-8',
    );
    const globalIdentity = `untitled:${normKeyOf(globalTemp)}`;
    writeWorkspaceSnapshotV2({
      root: mainRoot,
      recents: [mainRoot],
      refsByProject: {
        [`untitled:${normKeyOf(winTempFile)}`]: [path.resolve(winRef)],
        // info 窗口回落后的目标身份槽预置既有记忆：验证迁移是合并去重而非覆盖
        [`folder:${normKeyOf(winRoot)}`]: [path.resolve(refRoot)],
      },
      untitledConfigPath: globalTemp,
      identity: globalIdentity,
    });
    registerWindowRoot(winId, winRoot, winTempFile);

    const r = await workspaceRpc(makeProps('workspace:discardUntitled', [], winId));
    expect(r.ok).toBe(true);

    // info 只删窗口自己的临时文件；全局临时文件与全局 untitled 态原样保留
    expect(fsSync.existsSync(winTempFile)).toBe(false);
    expect(fsSync.existsSync(globalTemp)).toBe(true);
    const after = readWorkspaceSnapshotV2();
    expect(after.untitledConfigPath).toBe(globalTemp);
    expect(after.identity).toBe(globalIdentity);
    // info 窗口身份回落目录态：refs 记忆随身份迁移并与目标槽已有记忆合并（窗口内参考项目不失联）
    expect(after.refsByProject[`folder:${normKeyOf(winRoot)}`]).toEqual([
      path.resolve(refRoot),
      path.resolve(winRef),
    ]);
    expect(after.refsByProject[`untitled:${normKeyOf(winTempFile)}`]).toBeUndefined();
    expect(readWindowRootEntry(winId)?.configPath).toBeNull();
  });

  it('saveUntitled：窗口身份与全局身份相同（同根挂载）时，全局参考记忆不被搬走', async () => {
    const globalIdentity = `folder:${normKeyOf(mainRoot)}`;
    writeWorkspaceSnapshotV2({
      root: mainRoot,
      recents: [mainRoot],
      refsByProject: { [globalIdentity]: [path.resolve(refRoot)] },
      untitledConfigPath: null,
      identity: globalIdentity,
    });
    // info 同根且无 configPath → 窗口目录身份与全局 folder 身份重合（共享槽）
    registerWindowRoot(sharedWinId, mainRoot);

    const target = path.join(base, 'shared-saved.yuna-workspace');
    const r = await workspaceRpc(makeProps('workspace:saveUntitled', [target], sharedWinId));
    expect(r).toMatchObject({ ok: true, configPath: path.resolve(target) });

    const after = readWorkspaceSnapshotV2();
    // info 共享的全局槽属于 agent/host 窗口：身份与参考记忆原样保留
    expect(after.identity).toBe(globalIdentity);
    expect(after.refsByProject[globalIdentity]).toEqual([path.resolve(refRoot)]);
    // info 窗口新身份可见副本，且窗口挂载切到已保存文件
    expect(after.refsByProject[`file:${normKeyOf(target)}`]).toEqual([path.resolve(refRoot)]);
    expect(readWindowRootEntry(sharedWinId)?.configPath).toBe(path.resolve(target));
  });

  it('saveUntitled：保存成功后旧 untitled 临时文件被清理', async () => {
    const temp = path.join(base, 'workspaces', 'tmp-save-cleanup.yuna-workspace');
    await fs.writeFile(
      temp,
      JSON.stringify({ folders: [{ path: winRoot }, { path: winRef }] }),
      'utf-8',
    );
    const globalIdentity = `folder:${normKeyOf(mainRoot)}`;
    writeWorkspaceSnapshotV2({
      root: mainRoot,
      recents: [mainRoot],
      refsByProject: { [`untitled:${normKeyOf(temp)}`]: [path.resolve(winRef)] },
      untitledConfigPath: null,
      identity: globalIdentity,
    });
    registerWindowRoot(winId, winRoot, temp);

    const target = path.join(base, 'cleanup-saved.yuna-workspace');
    const r = await workspaceRpc(makeProps('workspace:saveUntitled', [target], winId));
    expect(r).toMatchObject({ ok: true, configPath: path.resolve(target) });

    // info 保存出的文件存在，旧临时文件随保存作废（避免 userData/workspaces 累积孤儿）
    expect(fsSync.existsSync(target)).toBe(true);
    expect(fsSync.existsSync(temp)).toBe(false);
    expect(readWindowRootEntry(winId)?.configPath).toBe(path.resolve(target));
  });

  it('saveUntitled：同一文件身份被其他窗口持有时不清空共享槽（参考记忆不丢失）', async () => {
    const winA = 'win-shared-a';
    const winB = 'win-shared-b';
    const sharedRoot = path.join(base, 'shared-main');
    const sharedRef = path.join(base, 'shared-ref');
    const sharedFile = path.join(base, 'shared.yuna-workspace');
    await fs.mkdir(sharedRoot, { recursive: true });
    await fs.mkdir(sharedRef, { recursive: true });
    await fs.writeFile(
      sharedFile,
      JSON.stringify({ folders: [{ path: sharedRoot }, { path: sharedRef }] }),
      'utf-8',
    );
    const sharedKey = `file:${normKeyOf(sharedFile)}`;
    writeWorkspaceSnapshotV2({
      root: sharedRoot,
      recents: [sharedRoot],
      refsByProject: { [sharedKey]: [path.resolve(sharedRef)] },
      untitledConfigPath: null,
      identity: `folder:${normKeyOf(sharedRoot)}`,
    });
    // info 两个窗口同时挂载同一工作区文件（共享同一身份键）
    registerWindowRoot(winA, sharedRoot, sharedFile);
    registerWindowRoot(winB, sharedRoot, sharedFile);
    try {
      const target = path.join(base, 'shared-a-saved.yuna-workspace');
      const r = await workspaceRpc(makeProps('workspace:saveUntitled', [target], winA));
      expect(r).toMatchObject({ ok: true, configPath: path.resolve(target) });

      const after = readWorkspaceSnapshotV2();
      // info 共享槽保留（B 窗口参考记忆不失联）；A 仅新增自身新身份副本
      expect(after.refsByProject[sharedKey]).toEqual([path.resolve(sharedRef)]);
      expect(after.refsByProject[`file:${normKeyOf(target)}`]).toEqual([path.resolve(sharedRef)]);
      expect(readWindowRootEntry(winA)?.configPath).toBe(path.resolve(target));
      expect(readWindowRootEntry(winB)?.configPath).toBe(sharedFile);
    } finally {
      unregisterWindowRoot(winA);
      unregisterWindowRoot(winB);
    }
  });

  it('discardUntitled：同根窗口回落身份与全局身份重合时不迁移会话（不并入全局线程列表）', async () => {
    const sameRootWin = 'win-same-root-discard';
    const tmpFile = path.join(base, 'workspaces', 'tmp-same-root.yuna-workspace');
    const sameRef = path.join(base, 'same-root-ref');
    await fs.mkdir(path.dirname(tmpFile), { recursive: true });
    await fs.mkdir(sameRef, { recursive: true });
    await fs.writeFile(
      tmpFile,
      JSON.stringify({ folders: [{ path: mainRoot }, { path: sameRef }] }),
      'utf-8',
    );
    const fromIdentity = `untitled:${normKeyOf(tmpFile)}`;
    const globalIdentity = `folder:${normKeyOf(mainRoot)}`;
    writeWorkspaceSnapshotV2({
      root: mainRoot,
      recents: [mainRoot],
      refsByProject: { [fromIdentity]: [path.resolve(sameRef)] },
      untitledConfigPath: null,
      identity: globalIdentity,
    });
    // info 窗口根 === 全局根：回落目标目录身份与全局身份重合
    registerWindowRoot(sameRootWin, mainRoot, tmpFile);
    const calls: Array<[string, string]> = [];
    registerIdentityMigrationSink((from, to) => calls.push([from, to]));
    try {
      const r = await workspaceRpc(makeProps('workspace:discardUntitled', [], sameRootWin));
      expect(r.ok).toBe(true);

      // info 会话不迁移（同根回落目标即全局身份，迁移会跨窗口泄漏到全局线程列表）
      expect(calls.some(([from]) => from === fromIdentity)).toBe(false);
      // info 参考记忆仍随身份回落合并（同根同工作区，参考项目共享合理）
      const after = readWorkspaceSnapshotV2();
      expect(after.refsByProject[globalIdentity]).toContain(path.resolve(sameRef));
      expect(after.refsByProject[fromIdentity]).toBeUndefined();
    } finally {
      unregisterWindowRoot(sameRootWin);
    }
  });
});
