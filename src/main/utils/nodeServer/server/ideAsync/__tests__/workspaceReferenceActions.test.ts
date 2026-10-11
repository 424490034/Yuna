/**
 * workspaceRpc reference 管理 action 测试。
 *
 * 覆盖：addReference 校验矩阵（存在性/目录/绝对路径/与主根冲突/嵌套/去重）、
 * removeReference（主项目禁删/未知键/成功移除）、workspace:get 返回 folders + untitledConfigPath、
 * refs 清单文件双写（folder 身份落盘 .yuna/references.json 跨实例共享）。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info 必须先于 workspaceRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

// info 隔离重依赖链（与 workspaceFsRootKey.test 相同的 mock 面）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-ref-test-attachments'),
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
  // info 窗口级工作区隔离新增通道（默认无独立窗口语义；仅下述两个测试窗口模拟 editor surface 独立窗口）
  getYunaWindowSurfaceById: jest.fn((winId: string) =>
    winId === 'win-editor' || winId === 'win-editor-file' ? 'editor' : null,
  ),
  focusYunaWindowById: jest.fn(async () => false),
  createAsyncEditorWindow: jest.fn(() => 'created'),
  resolveYunaWindowHostId: jest.fn(() => null),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import workspaceRpc from '../workspaceRpc';
import {
  workspaceStore,
  writeWorkspaceSnapshotV2,
  readWorkspaceSnapshotV2,
} from '../workspaceSnapshot';
import { registerWindowRoot, unregisterWindowRoot } from '../workspaceWindowRoots';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

let mainRoot = '';
let refA = '';
let refB = '';

/** 构造 RPC 入参（缺省不带窗口身份走 legacy 全局语义；窗口级用例显式传入已注册 winId） */
function makeProps(action: string, args: unknown[], winId = ''): Props {
  return {
    requestBody: { body: { action, args, ...(winId ? { yunaWinId: winId } : {}) } },
  } as unknown as Props;
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-ref-test-'));
  mainRoot = path.join(base, 'main');
  refA = path.join(base, 'ref-a');
  refB = path.join(base, 'ref-b');
  await fs.mkdir(mainRoot, { recursive: true });
  await fs.mkdir(refA, { recursive: true });
  await fs.mkdir(refB, { recursive: true });
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: mainRoot,
    recents: [mainRoot],
    refsByProject: {},
    untitledConfigPath: null,
  });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('workspace:addReference', () => {
  it('成功添加参考项目并反映到 workspace:get folders', async () => {
    const r = await workspaceRpc(makeProps('workspace:addReference', [refA]));
    expect(r.ok).toBe(true);
    const get = await workspaceRpc(makeProps('workspace:get', []));
    expect(get.ok).toBe(true);
    const folders = get.folders as Array<{ rootKey: string; kind: string; absPath: string }>;
    expect(folders).toHaveLength(2);
    expect(folders[0]).toMatchObject({ rootKey: 'main', kind: 'main' });
    expect(folders[1]).toMatchObject({ kind: 'reference', absPath: refA });
    // info 单向身份升级：folder 态绑定首个子项目即创建 untitled 临时工作区
    expect((get as { untitledConfigPath?: string | null }).untitledConfigPath).toBeTruthy();
  });

  it('路径不存在 / 非目录 / 非绝对路径均拒绝', async () => {
    const missing = await workspaceRpc(
      makeProps('workspace:addReference', [path.join(path.dirname(mainRoot), 'no-such-dir')]),
    );
    expect(missing).toMatchObject({ ok: false, error: 'path-not-found' });

    const fileAbs = path.join(mainRoot, 'plain.txt');
    await fs.writeFile(fileAbs, 'x');
    const notDir = await workspaceRpc(makeProps('workspace:addReference', [fileAbs]));
    expect(notDir).toMatchObject({ ok: false, error: 'not-a-directory' });

    const rel = await workspaceRpc(makeProps('workspace:addReference', ['relative/dir']));
    expect(rel).toMatchObject({ ok: false, error: 'invalid-path' });
  });

  it('与主项目相同或嵌套拒绝', async () => {
    const same = await workspaceRpc(makeProps('workspace:addReference', [mainRoot]));
    expect(same).toMatchObject({ ok: false, error: 'same-as-main' });

    await fs.mkdir(path.join(mainRoot, 'sub'), { recursive: true });
    const child = await workspaceRpc(makeProps('workspace:addReference', [path.join(mainRoot, 'sub')]));
    expect(child).toMatchObject({ ok: false, error: 'nested-with-main' });
  });

  it('参考项目之间嵌套拒绝', async () => {
    await workspaceRpc(makeProps('workspace:addReference', [refA]));
    const nested = await workspaceRpc(
      makeProps('workspace:addReference', [path.join(refA, 'inner')]),
    );
    await fs.mkdir(path.join(refA, 'inner'), { recursive: true });
    const nested2 = await workspaceRpc(
      makeProps('workspace:addReference', [path.join(refA, 'inner')]),
    );
    expect(nested.ok).toBe(false);
    expect(nested2).toMatchObject({ ok: false, error: 'nested-with-reference' });
  });

  it('重复添加去重（幂等拒绝）', async () => {
    const first = await workspaceRpc(makeProps('workspace:addReference', [refB]));
    expect(first.ok).toBe(true);
    const dup = await workspaceRpc(makeProps('workspace:addReference', [refB]));
    expect(dup).toMatchObject({ ok: false, error: 'already-referenced' });
  });
});

describe('workspace:removeReference', () => {
  it('主项目禁止移除', async () => {
    const r = await workspaceRpc(makeProps('workspace:removeReference', ['main']));
    expect(r).toMatchObject({ ok: false, error: 'cannot-remove-main' });
  });

  it('未知 rootKey 拒绝', async () => {
    const r = await workspaceRpc(makeProps('workspace:removeReference', ['d:/nowhere']));
    expect(r).toMatchObject({ ok: false, error: 'not-referenced' });
  });

  it('成功移除后 folders 同步收缩', async () => {
    const r = await workspaceRpc(makeProps('workspace:removeReference', [refB.replace(/\\/g, '/').toLowerCase()]));
    expect(r.ok).toBe(true);
    const get = await workspaceRpc(makeProps('workspace:get', []));
    const keys = ((get.folders ?? []) as Array<{ rootKey: string }>).map((f) => f.rootKey);
    expect(keys).toContain('main');
    expect(keys).not.toContain(refB.replace(/\\/g, '/').toLowerCase());
  });
});

describe('workspace:addReference 指定 mainPath（历史工作区绑定）', () => {
  let histRoot = '';
  let histRef = '';

  beforeAll(async () => {
    const base = path.dirname(mainRoot);
    histRoot = path.join(base, 'hist-main');
    histRef = path.join(base, 'hist-ref');
    await fs.mkdir(histRoot, { recursive: true });
    await fs.mkdir(histRef, { recursive: true });
  });

  it('为历史主项目添加参考项目（不影响当前 root 的 refs）', async () => {
    // info 当前 root=mainRoot，refs 里已无 refB（上一组用例移除）
    const r = await workspaceRpc(makeProps('workspace:addReference', [histRef, histRoot]));
    expect(r.ok).toBe(true);
    const snap = workspaceStore.get(StoreStorageKey.IdeYunaWorkspaceStore) as {
      identity?: string | null;
      refsByProject: Record<string, string[]>;
    };
    // info 历史主项目按其 folder 身份键落位（历史项目自身身份，与当前挂载身份无关）
    const histKey = `folder:${histRoot.replace(/\\/g, '/').toLowerCase()}`;
    expect(snap.refsByProject[histKey]).toEqual([histRef]);
    // info 当前工作区（untitled 身份）的 refs 未被污染（不含 histRef）
    const curIdentity = snap.identity ?? '';
    expect((snap.refsByProject[curIdentity] ?? []).some((p) => p === histRef)).toBe(false);
  });

  it('mainPath 校验矩阵以指定主项目为基准', async () => {
    const same = await workspaceRpc(makeProps('workspace:addReference', [histRoot, histRoot]));
    expect(same).toMatchObject({ ok: false, error: 'same-as-main' });

    // info refA 与 histRoot 同级不嵌套，但与 histRef 嵌套校验独立——用 refA 内子目录命中 nested-with-reference
    await fs.mkdir(path.join(histRef, 'inner'), { recursive: true });
    const nestedRef = await workspaceRpc(
      makeProps('workspace:addReference', [path.join(histRef, 'inner'), histRoot]),
    );
    expect(nestedRef).toMatchObject({ ok: false, error: 'nested-with-reference' });

    // info mainPath 自身不存在 → path-not-found（主项目校验）
    const ghostMain = await workspaceRpc(
      makeProps('workspace:addReference', [refA, path.join(path.dirname(mainRoot), 'ghost-main')]),
    );
    expect(ghostMain).toMatchObject({ ok: false, error: 'path-not-found' });
  });

  it('mainPath 省略时回落当前 root（untitled 身份键写入）', async () => {
    const r = await workspaceRpc(makeProps('workspace:addReference', [refB]));
    expect(r.ok).toBe(true);
    const snap = workspaceStore.get(StoreStorageKey.IdeYunaWorkspaceStore) as {
      identity?: string | null;
      refsByProject: Record<string, string[]>;
    };
    // info 当前身份已升级为 untitled：refs 记忆落 untitled 身份键
    const curIdentity = snap.identity ?? '';
    expect(snap.refsByProject[curIdentity]).toContain(refB);
  });
});

/** 路径 → 参考项目 rootKey（与 buildFolder 内 normRootKey 同形） */
function normKeyOf(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 读取指定身份键下的参考项目记忆（缺省视为空数组） */
function refsOf(identity: string): string[] {
  const snap = workspaceStore.get(StoreStorageKey.IdeYunaWorkspaceStore) as
    | { refsByProject?: Record<string, string[]> }
    | undefined;
  return snap?.refsByProject?.[identity] ?? [];
}

describe('workspace:removeReference 按调用窗口解析身份键（editor-window-isolation）', () => {
  const editorWin = 'win-editor';
  const editorFileWin = 'win-editor-file';
  /** 全局身份键（另一工作区的记忆槽，作为「不得被越界改动」的哨兵） */
  let globalKey = '';
  /** editor 窗口自持根（≠ 全局根） */
  let editorRoot = '';
  /** editor 文件挂载窗口的根（与参考项目目录同级，避免嵌套校验命中） */
  let editorFileRoot = '';
  /** editor 窗口挂载的 .yuna-workspace 文件绝对路径（file 身份来源） */
  let editorWorkspaceFile = '';

  beforeAll(async () => {
    editorRoot = path.join(path.dirname(mainRoot), 'editor-main');
    editorFileRoot = path.join(path.dirname(mainRoot), 'editor-file-main');
    editorWorkspaceFile = path.join(path.dirname(mainRoot), 'team.yuna-workspace');
    await fs.mkdir(editorRoot, { recursive: true });
    await fs.mkdir(editorFileRoot, { recursive: true });
    // info 窗口根 ≠ 全局快照根：模拟 editor 窗口打开与 agent 窗口不同的项目（窗口级隔离）
    registerWindowRoot(editorWin, editorRoot);
    // info 文件挂载形态：窗口根 + configPath → file 身份（与全局 folder 身份天然不同）
    registerWindowRoot(editorFileWin, editorFileRoot, editorWorkspaceFile);
    // info 自建确定快照基线（清掉前序用例留下的 untitled 态）：本组用例不依赖执行顺序；
    // info 全局身份键下放哨兵参考 refB，用于校验「移除只收敛本窗口身份键」
    globalKey = `folder:${normKeyOf(mainRoot)}`;
    writeWorkspaceSnapshotV2({
      root: mainRoot,
      recents: [mainRoot],
      refsByProject: { [globalKey]: [refB] },
      untitledConfigPath: null,
      identity: globalKey,
    });
  });

  afterAll(() => {
    unregisterWindowRoot(editorWin);
    unregisterWindowRoot(editorFileWin);
  });

  it('窗口根 ≠ 全局根：添加后 folders 可见且同窗口可移除，不越界改动全局记忆', async () => {
    const key = normKeyOf(refB);
    const add = await workspaceRpc(makeProps('workspace:addReference', [refB], editorWin));
    expect(add.ok).toBe(true);

    const get = await workspaceRpc(makeProps('workspace:get', [], editorWin));
    const keys = ((get.folders ?? []) as Array<{ rootKey: string }>).map((f) => f.rootKey);
    expect(keys).toContain(key);

    const remove = await workspaceRpc(makeProps('workspace:removeReference', [key], editorWin));
    expect(remove.ok).toBe(true);

    const after = await workspaceRpc(makeProps('workspace:get', [], editorWin));
    const afterKeys = ((after.folders ?? []) as Array<{ rootKey: string }>).map((f) => f.rootKey);
    expect(afterKeys).not.toContain(key);
    // info 不变量：移除只收敛本窗口身份键，全局（其他窗口）记忆原样保留
    expect(refsOf(globalKey)).toEqual([refB]);
  });

  it('.yuna-workspace 文件挂载身份（file 键）：添加后可见且同窗口可移除，并回写载体文件', async () => {
    const key = normKeyOf(refA);
    const fileKey = `file:${normKeyOf(editorWorkspaceFile)}`;
    // info 该窗口的挂载载体：真实写出一份含参考项目的 .yuna-workspace 文件（模拟用户打开的组合工作区）
    await fs.writeFile(
      editorWorkspaceFile,
      JSON.stringify({ folders: [{ path: editorFileRoot }, { path: refA }] }),
      'utf-8',
    );

    const add = await workspaceRpc(makeProps('workspace:addReference', [refA], editorFileWin));
    expect(add.ok).toBe(true);
    // info 参考记忆按 file 身份键落位（与全局身份键隔离）
    expect(refsOf(fileKey)).toEqual([refA]);

    const get = await workspaceRpc(makeProps('workspace:get', [], editorFileWin));
    const keys = ((get.folders ?? []) as Array<{ rootKey: string }>).map((f) => f.rootKey);
    expect(keys).toContain(key);

    const remove = await workspaceRpc(
      makeProps('workspace:removeReference', [key], editorFileWin),
    );
    expect(remove.ok).toBe(true);

    const after = await workspaceRpc(makeProps('workspace:get', [], editorFileWin));
    const afterKeys = ((after.folders ?? []) as Array<{ rootKey: string }>).map((f) => f.rootKey);
    expect(afterKeys).not.toContain(key);
    expect(refsOf(fileKey)).toEqual([]);
    expect(refsOf(globalKey)).toEqual([refB]);

    // info 载体回写：挂载文件同步收缩为仅剩主项目（否则重开/冷启动按旧内容恢复，被移除项复活）
    const fileContent = JSON.parse(await fs.readFile(editorWorkspaceFile, 'utf-8')) as {
      folders: Array<{ path: string }>;
    };
    expect(fileContent.folders).toHaveLength(1);
    const fileDir = path.dirname(editorWorkspaceFile);
    expect(path.resolve(fileDir, fileContent.folders[0].path)).toBe(path.resolve(editorFileRoot));
  });
});

describe('workspace:removeReference 回写全局身份载体（global-file-carrier）', () => {
  it('未注册窗口以 file 身份挂载工作区文件时，移除参考项目同步收缩文件内容', async () => {
    const wsFile = path.join(path.dirname(mainRoot), 'global-combo.yuna-workspace');
    await fs.writeFile(
      wsFile,
      JSON.stringify({ folders: [{ path: mainRoot }, { path: refA }] }),
      'utf-8',
    );
    // info 未注册窗口 = 全局语义：打开组合工作区文件，参考记忆落 file 身份键
    const open = await workspaceRpc(makeProps('workspace:openWorkspaceFile', [wsFile]));
    expect(open.ok).toBe(true);
    const fileKey = `file:${normKeyOf(wsFile)}`;
    expect(refsOf(fileKey)).toEqual([path.resolve(refA)]);

    const key = normKeyOf(refA);
    const get = await workspaceRpc(makeProps('workspace:get', []));
    const keys = ((get.folders ?? []) as Array<{ rootKey: string }>).map((f) => f.rootKey);
    expect(keys).toContain(key);

    const remove = await workspaceRpc(makeProps('workspace:removeReference', [key]));
    expect(remove.ok).toBe(true);
    expect(refsOf(fileKey)).toEqual([]);

    // info 载体按全局身份反推（file 键 → 文件路径），同步收缩为仅剩主项目
    const content = JSON.parse(await fs.readFile(wsFile, 'utf-8')) as {
      folders: Array<{ path: string }>;
    };
    expect(content.folders).toHaveLength(1);
    expect(path.resolve(path.dirname(wsFile), content.folders[0].path)).toBe(
      path.resolve(mainRoot),
    );
  });

  it('添加参考项目即回写载体文件，并保留文件中已有的条目自定义名', async () => {
    const wsFile = path.join(path.dirname(mainRoot), 'named-combo.yuna-workspace');
    // info 用户手写的组合工作区：主项目与参考项目各带自定义展示名
    await fs.writeFile(
      wsFile,
      JSON.stringify({
        folders: [
          { path: mainRoot, name: '我的主项目' },
          { path: refB, name: '别名B' },
        ],
      }),
      'utf-8',
    );
    const open = await workspaceRpc(makeProps('workspace:openWorkspaceFile', [wsFile]));
    expect(open.ok).toBe(true);

    const add = await workspaceRpc(makeProps('workspace:addReference', [refA]));
    expect(add.ok).toBe(true);

    // info 文件与记忆同步：新增项落盘，且既有自定义名不被目录名覆盖
    const content = JSON.parse(await fs.readFile(wsFile, 'utf-8')) as {
      folders: Array<{ path: string; name?: string }>;
    };
    expect(content.folders).toHaveLength(3);
    expect(content.folders[0].name).toBe('我的主项目');
    expect(content.folders[1].name).toBe('别名B');
    const fileDir = path.dirname(wsFile);
    expect(path.resolve(fileDir, content.folders[2].path)).toBe(path.resolve(refA));
  });

  it('添加后再移除并重开文件：被移除的参考项目不再复活', async () => {
    const wsFile = path.join(path.dirname(mainRoot), 'roundtrip.yuna-workspace');
    await fs.writeFile(
      wsFile,
      JSON.stringify({ folders: [{ path: mainRoot }, { path: refB }] }),
      'utf-8',
    );
    const fileKey = `file:${normKeyOf(wsFile)}`;
    await workspaceRpc(makeProps('workspace:openWorkspaceFile', [wsFile]));

    // info 添加时载体文件同步（否则后续移除会因文件与记忆分叉而放弃回写）
    const add = await workspaceRpc(makeProps('workspace:addReference', [refA]));
    expect(add.ok).toBe(true);
    const afterAdd = JSON.parse(await fs.readFile(wsFile, 'utf-8')) as {
      folders: Array<{ path: string }>;
    };
    expect(afterAdd.folders).toHaveLength(3);

    // info 模拟用户重开该工作区文件：身份回到 file，记忆按文件内容重建
    await workspaceRpc(makeProps('workspace:openWorkspaceFile', [wsFile]));
    expect(refsOf(fileKey).map((p) => normKeyOf(p))).toEqual([
      normKeyOf(path.resolve(refB)),
      normKeyOf(path.resolve(refA)),
    ]);

    const remove = await workspaceRpc(makeProps('workspace:removeReference', [normKeyOf(refA)]));
    expect(remove.ok).toBe(true);
    const afterRemove = JSON.parse(await fs.readFile(wsFile, 'utf-8')) as {
      folders: Array<{ path: string }>;
    };
    expect(afterRemove.folders).toHaveLength(2);

    // info 再次重开：被移除项不复活
    await workspaceRpc(makeProps('workspace:openWorkspaceFile', [wsFile]));
    expect(refsOf(fileKey).some((p) => normKeyOf(p) === normKeyOf(refA))).toBe(false);
    expect(refsOf(fileKey).some((p) => normKeyOf(p) === normKeyOf(refB))).toBe(true);
  });

  it('打开已保存工作区后连续添加再移除：身份不漂移，原文件即活跃载体', async () => {
    const wsFile = path.join(path.dirname(mainRoot), 'direct-carrier.yuna-workspace');
    await fs.writeFile(
      wsFile,
      JSON.stringify({ folders: [{ path: mainRoot }, { path: refB }] }),
      'utf-8',
    );
    const fileKey = `file:${normKeyOf(wsFile)}`;
    await workspaceRpc(makeProps('workspace:openWorkspaceFile', [wsFile]));

    const add = await workspaceRpc(makeProps('workspace:addReference', [refA]));
    expect(add.ok).toBe(true);
    // info 身份保持在已保存文件键上：不另建 untitled 临时工作区（否则移除只会回写临时文件，原文件残留）
    const afterAdd = readWorkspaceSnapshotV2();
    expect(afterAdd.identity).toBe(fileKey);
    expect(afterAdd.untitledConfigPath).toBeNull();
    expect(refsOf(fileKey).map((p) => normKeyOf(p))).toEqual([
      normKeyOf(path.resolve(refB)),
      normKeyOf(path.resolve(refA)),
    ]);

    // info 不重开直接移除：原文件同步收敛
    const remove = await workspaceRpc(makeProps('workspace:removeReference', [normKeyOf(refA)]));
    expect(remove.ok).toBe(true);
    const content = JSON.parse(await fs.readFile(wsFile, 'utf-8')) as {
      folders: Array<{ path: string }>;
    };
    expect(content.folders).toHaveLength(2);

    // info 重开：被移除项不复活
    await workspaceRpc(makeProps('workspace:openWorkspaceFile', [wsFile]));
    expect(refsOf(fileKey).some((p) => normKeyOf(p) === normKeyOf(refA))).toBe(false);
  });
});

describe('workspace refs 清单文件双写（.yuna/references.json 跨实例共享）', () => {
  /** 独立主项目根（folder 身份挂载，不与前置用例的 untitled 态相互污染） */
  let fileMainRoot = '';
  /** 该主项目的清单文件绝对路径 */
  let refsFilePath = '';

  /** 重置快照为纯 folder 身份（store refs 为空；identity 显式 folder 键） */
  function resetFolderSnapshot(): void {
    writeWorkspaceSnapshotV2({
      root: fileMainRoot,
      recents: [fileMainRoot],
      refsByProject: {},
      untitledConfigPath: null,
      identity: `folder:${normKeyOf(fileMainRoot)}`,
    });
  }

  beforeAll(async () => {
    fileMainRoot = path.join(path.dirname(mainRoot), 'refs-file-main');
    refsFilePath = path.join(fileMainRoot, '.yuna', 'references.json');
    await fs.mkdir(fileMainRoot, { recursive: true });
  });

  it('folder 身份添加参考项目：清单文件落盘主项目内（身份升级搬键不清文件）', async () => {
    resetFolderSnapshot();
    const add = await workspaceRpc(makeProps('workspace:addReference', [refA]));
    expect(add.ok).toBe(true);
    // info 文件权威内容 = 添加后清单；refs 记忆虽搬到 untitled 键，文件保留为目录态持久记忆
    const raw = JSON.parse(await fs.readFile(refsFilePath, 'utf-8')) as { refs: string[] };
    expect(raw.refs.map((p) => normKeyOf(p))).toEqual([normKeyOf(refA)]);
  });

  it('store 为空但清单文件有项：移除仍命中（基底文件优先）并落盘空清单', async () => {
    // info 模拟另一实例只写了文件、本实例 store 无记忆的分叉场景：文件通道必须可见可删
    resetFolderSnapshot();
    await fs.mkdir(path.dirname(refsFilePath), { recursive: true });
    await fs.writeFile(refsFilePath, JSON.stringify({ refs: [refA] }), 'utf-8');
    const remove = await workspaceRpc(
      makeProps('workspace:removeReference', [normKeyOf(refA)]),
    );
    expect(remove.ok).toBe(true);
    // info 空清单显式落盘（防被移除项经文件通道复活），store folder 键同步收缩
    const raw = JSON.parse(await fs.readFile(refsFilePath, 'utf-8')) as { refs: string[] };
    expect(raw.refs).toEqual([]);
    expect(refsOf(`folder:${normKeyOf(fileMainRoot)}`)).toEqual([]);
  });

  it('mainPath 历史主项目绑定：清单文件写入该项目目录（不升级当前身份）', async () => {
    resetFolderSnapshot();
    const add = await workspaceRpc(makeProps('workspace:addReference', [refB, fileMainRoot]));
    expect(add.ok).toBe(true);
    const raw = JSON.parse(await fs.readFile(refsFilePath, 'utf-8')) as { refs: string[] };
    expect(raw.refs.map((p) => normKeyOf(p))).toEqual([normKeyOf(refB)]);
    // info 历史绑定不升级当前身份：identity 保持 folder 键原样
    const snap = readWorkspaceSnapshotV2();
    expect(snap.identity).toBe(`folder:${normKeyOf(fileMainRoot)}`);
  });

  it('listRecents.refsByPath 与 folders 同源：store 无 folder 键但清单文件有项时仍返回', async () => {
    // info 模拟另一实例仅写入清单文件、本实例 store 无该 folder 键的分叉场景：
    // info folders 组装走文件优先能显示，refsByPath 必须同样可见，否则侧栏展示与权威分叉
    resetFolderSnapshot();
    await fs.rm(path.dirname(refsFilePath), { recursive: true, force: true });
    // info 对照基线：无清单文件时该 folder 键不出现（键集不会凭空产生，断言非恒真）
    const before = await workspaceRpc(makeProps('workspace:listRecents', []));
    const beforeRefs = (before.refsByPath ?? {}) as Record<string, string[]>;
    expect(beforeRefs[`folder:${normKeyOf(fileMainRoot)}`]).toBeUndefined();
    await fs.mkdir(path.dirname(refsFilePath), { recursive: true });
    await fs.writeFile(refsFilePath, JSON.stringify({ refs: [refA] }), 'utf-8');
    expect(refsOf(`folder:${normKeyOf(fileMainRoot)}`)).toEqual([]);
    const r = await workspaceRpc(makeProps('workspace:listRecents', []));
    const refsByPath = (r.refsByPath ?? {}) as Record<string, string[]>;
    expect(refsByPath[`folder:${normKeyOf(fileMainRoot)}`]?.map((p) => normKeyOf(p))).toEqual([
      normKeyOf(refA),
    ]);
  });
});
