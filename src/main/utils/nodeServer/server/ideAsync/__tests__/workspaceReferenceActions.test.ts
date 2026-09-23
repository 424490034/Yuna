/**
 * workspaceRpc reference 管理 action 测试。
 *
 * 覆盖：addReference 校验矩阵（存在性/目录/绝对路径/与主根冲突/嵌套/去重）、
 * removeReference（主项目禁删/未知键/成功移除）、workspace:get 返回 folders + untitledConfigPath。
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
  // info 窗口级工作区隔离新增通道（本套件无独立窗口语义，统一空实现）
  getYunaWindowSurfaceById: jest.fn(() => null),
  focusYunaWindowById: jest.fn(async () => false),
  createAsyncEditorWindow: jest.fn(() => 'created'),
  resolveYunaWindowHostId: jest.fn(() => null),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import workspaceRpc from '../workspaceRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

let mainRoot = '';
let refA = '';
let refB = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return {
    requestBody: { body: { action, args, yunaWinId: 'win-test' } },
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
