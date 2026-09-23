/**
 * workspaceIdentity 测试 — 工作区身份键推导/流转/存量迁移（工作区身份语义）。
 *
 * 覆盖：身份键格式（folder:/untitled:/file: 前缀）、读取推导（存量快照零迁移）、
 * refsByProject 键升级迁移、身份流转（升级/保存迁移/重开 folder 找回）。
 */

import './helpers/messagePortPolyfill';

// info 隔离重依赖链（与 workspaceUntitled.test 相同 mock 面）
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-identity-test-attachments'),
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

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import workspaceRpc from '../workspaceRpc';
import {
  workspaceStore,
  readWorkspaceSnapshotV2,
  readIdeWorkspaceIdentity,
  migrateLegacyRefsKeys,
} from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return {
    requestBody: { body: { action, args, yunaWinId: 'win-test' } },
  } as unknown as Props;
}

let base = '';

beforeAll(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-identity-'));
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(base, { recursive: true, force: true });
});

describe('workspaceIdentity 身份键格式', () => {
  it('folder 身份：folder:<normRootKey(root)>', async () => {
    const dir = path.join(base, 'proj-a');
    await fs.mkdir(dir, { recursive: true });
    await workspaceRpc(makeProps('workspace:openPath', [dir]));
    const identity = readIdeWorkspaceIdentity();
    expect(identity).toBe(`folder:${dir.replace(/\\/g, '/').toLowerCase()}`);
  });

  it('untitled 身份：绑定子项目后升级为 untitled:<tmp>', async () => {
    const dir = path.join(base, 'proj-b');
    const ref = path.join(base, 'ref-b');
    await fs.mkdir(dir, { recursive: true });
    await fs.mkdir(ref, { recursive: true });
    await workspaceRpc(makeProps('workspace:openPath', [dir]));
    const r = await workspaceRpc(makeProps('workspace:addReference', [ref]));
    expect(r.ok).toBe(true);
    const snap = readWorkspaceSnapshotV2();
    expect(snap.untitledConfigPath).toBeTruthy();
    expect(readIdeWorkspaceIdentity()).toBe(
      `untitled:${snap.untitledConfigPath!.replace(/\\/g, '/').toLowerCase()}`
    );
  });

  it('移除全部子项目不降级：身份保持 untitled', async () => {
    const snap0 = readWorkspaceSnapshotV2();
    const folders = (
      await workspaceRpc(makeProps('workspace:get', []))
    ).folders as Array<{ kind: string; rootKey: string }>;
    for (const f of folders.filter((x) => x.kind === 'reference')) {
      await workspaceRpc(makeProps('workspace:removeReference', [f.rootKey]));
    }
    void snap0;
    expect(readIdeWorkspaceIdentity()).toBe(
      `untitled:${readWorkspaceSnapshotV2().untitledConfigPath!.replace(/\\/g, '/').toLowerCase()}`
    );
  });

  it('保存工作区：身份迁移到 file:<target>，untitled 标记清除', async () => {
    const snap = readWorkspaceSnapshotV2();
    const target = path.join(path.dirname(snap.root!), 'proj-b.yuna-workspace');
    const r = await workspaceRpc(makeProps('workspace:saveUntitled', [target]));
    expect(r.ok).toBe(true);
    expect(readIdeWorkspaceIdentity()).toBe(
      `file:${target.replace(/\\/g, '/').toLowerCase()}`
    );
    expect(readWorkspaceSnapshotV2().untitledConfigPath).toBeNull();
  });

  it('重开 .yuna-workspace：身份为 file:<该文件>', async () => {
    const snap = readWorkspaceSnapshotV2();
    await workspaceRpc(makeProps('workspace:closeFolder', []));
    const r = await workspaceRpc(makeProps('workspace:openPath', [path.join(path.dirname(snap.root!), 'proj-b.yuna-workspace')]));
    expect(r.ok).toBe(true);
    expect(readIdeWorkspaceIdentity()).toBe(
      `file:${path.join(path.dirname(snap.root!), 'proj-b.yuna-workspace').replace(/\\/g, '/').toLowerCase()}`
    );
  });

  it('重开主项目目录：回到 folder 身份（folder 身份仅在单独打开目录时存在）', async () => {
    const snap = readWorkspaceSnapshotV2();
    // info 用 .yuna-workspace 文件的主项目路径单独打开
    const content = JSON.parse(
      await fs.readFile(path.join(path.dirname(snap.root!), 'proj-b.yuna-workspace'), 'utf-8')
    ) as { folders: Array<{ path: string }> };
    const mainAbs = path.resolve(path.dirname(snap.root!), content.folders[0].path);
    await workspaceRpc(makeProps('workspace:openPath', [mainAbs]));
    expect(readIdeWorkspaceIdentity()).toBe(
      `folder:${mainAbs.replace(/\\/g, '/').toLowerCase()}`
    );
  });
});

describe('存量快照零迁移推导', () => {
  it('无 identity 字段的存量快照：推导为 folder 键（与旧 workspaceRoot 语义等价）', () => {
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: 'D:\\Work\\Demo',
      recents: [],
      refsByProject: {},
      untitledConfigPath: null,
    } as unknown as Record<string, unknown>);
    expect(readIdeWorkspaceIdentity()).toBe('folder:d:/work/demo');
  });

  it('refsByProject 旧键迁移：normRootKey 键 → folder: 前缀键', () => {
    workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
      root: 'D:\\Work\\Demo',
      recents: [],
      refsByProject: { 'd:/work/demo': ['D:/Work/Ref'] },
      untitledConfigPath: null,
    } as unknown as Record<string, unknown>);
    const migrated = migrateLegacyRefsKeys(readWorkspaceSnapshotV2());
    expect(migrated.refsByProject['folder:d:/work/demo']).toEqual(['D:/Work/Ref']);
  });
});
