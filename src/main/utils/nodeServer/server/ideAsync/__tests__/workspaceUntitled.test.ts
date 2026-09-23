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
jest.mock('../../../../aiRuntime/ide/lsp/LspService', () => ({
  lspService: { syncDocument: jest.fn(() => Promise.resolve()) },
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
import workspaceRpc from '../workspaceRpc';
import {
  workspaceStore,
  readWorkspaceSnapshotV2,
  writeWorkspaceSnapshotV2,
} from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

let base = '';
let mainRoot = '';
let refRoot = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return {
    requestBody: { body: { action, args, yunaWinId: 'win-test' } },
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
});

describe('pickSaveUntitledPath 原生保存对话框', () => {
  // info 与 workspaceRpc 同源引用（moduleNameMapper 单例）：直接改写 dialog.showSaveDialog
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
  // info 与 workspaceRpc 同源引用（moduleNameMapper 单例）：直接改写 dialog.showOpenDialog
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
