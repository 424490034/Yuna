/**
 * workspaceRpc `fs:importEntries`（仓外拖放导入）测试。
 *
 * 场景矩阵：
 * - 复制语义：源保留、目标落地、重名按增量命名避让、目录递归
 * - 多源逐项独立成败（失败项进 skipped，不影响同批其余项）
 * - 校验：空源拒绝、目标越界拒绝、目标非目录/不存在拒绝
 * - 门禁：参考项目默认放行，显式关闭后 path-readonly
 * - 自嵌套保护：源为目标目录自身/祖先时跳过
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info 必须先于 workspaceRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

// info 隔离重依赖链：ideChatService→LspService→p-queue(ESM) 无法被 jest 解析，且本测试仅消费附件常量与 LSP 同步接口
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-import-test-attachments'),
}));
// info 以下均为 workspaceRpc 直接导入的边缘能力，本测试不触达其内部行为，仅隔离其传递依赖链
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
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import workspaceRpc from '../workspaceRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { settingsStore } from '../settingsRpc';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

/** 主项目临时根（含 src/） */
let mainRoot = '';
/** 参考项目临时根 */
let refRoot = '';
/** 参考项目规范化 rootKey */
let refRootKey = '';
/** 仓外源目录（模拟操作系统拖入的文件来源） */
let externalRoot = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return {
    requestBody: { body: { action, args } },
  } as unknown as Props;
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-import-test-'));
  mainRoot = path.join(base, 'main-project');
  refRoot = path.join(base, 'ref-project');
  externalRoot = path.join(base, 'external');
  await fs.mkdir(path.join(mainRoot, 'src'), { recursive: true });
  await fs.mkdir(refRoot, { recursive: true });
  await fs.mkdir(path.join(externalRoot, 'ext-dir'), { recursive: true });
  await fs.writeFile(path.join(mainRoot, 'src', 'a.ts'), 'export const a = 1;\n');
  await fs.writeFile(path.join(externalRoot, 'ext-a.ts'), 'export const extA = 1;\n');
  await fs.writeFile(path.join(externalRoot, 'ext-dir', 'nested.txt'), 'nested\n');
  refRootKey = refRoot.replace(/\\/g, '/').toLowerCase();
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: mainRoot,
    recents: [mainRoot],
    refsByProject: {
      [mainRoot.replace(/\\/g, '/').toLowerCase()]: [refRoot],
    },
  });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  await fs.rm(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('fs:importEntries 复制语义', () => {
  it('导入仓外文件到指定目录：源保留、目标落地', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        { absPaths: [path.join(externalRoot, 'ext-a.ts')], destDirRel: 'src' },
      ]),
    );
    expect(r.ok).toBe(true);
    expect(r.imported).toEqual([{ name: 'ext-a.ts', rel: 'src/ext-a.ts', isDir: false }]);
    expect(r.skipped).toEqual([]);
    await expect(fs.readFile(path.join(mainRoot, 'src', 'ext-a.ts'), 'utf-8')).resolves.toBe(
      'export const extA = 1;\n',
    );
    // info 复制语义：源文件仍在
    await expect(fs.readFile(path.join(externalRoot, 'ext-a.ts'), 'utf-8')).resolves.toBe(
      'export const extA = 1;\n',
    );
  });

  it('重名自动增量命名且不覆盖既有文件', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        { absPaths: [path.join(externalRoot, 'ext-a.ts')], destDirRel: 'src' },
      ]),
    );
    expect(r.ok).toBe(true);
    expect((r.imported as Array<{ name: string }>)[0].name).toBe('ext-a - copy.ts');
    await expect(fs.readFile(path.join(mainRoot, 'src', 'ext-a.ts'), 'utf-8')).resolves.toBe(
      'export const extA = 1;\n',
    );
  });

  it('导入仓外目录：递归复制其内容', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [{ absPaths: [path.join(externalRoot, 'ext-dir')], destDirRel: '' }]),
    );
    expect(r.ok).toBe(true);
    await expect(fs.readFile(path.join(mainRoot, 'ext-dir', 'nested.txt'), 'utf-8')).resolves.toBe('nested\n');
  });

  it('多源逐项独立成败：缺失源进入 skipped，其余正常导入', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        {
          absPaths: [path.join(externalRoot, 'ext-dir', 'nested.txt'), path.join(externalRoot, 'missing.bin')],
          destDirRel: 'src',
        },
      ]),
    );
    expect(r.ok).toBe(true);
    expect((r.imported as Array<{ name: string }>).map((i) => i.name)).toEqual(['nested.txt']);
    expect(r.skipped).toEqual([{ name: 'missing.bin', reason: 'path-not-found' }]);
  });
});

describe('fs:importEntries 校验与门禁', () => {
  afterEach(() => {
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  });

  it('空源列表拒绝', async () => {
    const r = await workspaceRpc(makeProps('fs:importEntries', [{ absPaths: [], destDirRel: '' }]));
    expect(r).toMatchObject({ ok: false, error: 'invalid-import-payload' });
  });

  it('目标目录越界拒绝', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        { absPaths: [path.join(externalRoot, 'ext-a.ts')], destDirRel: '../escape' },
      ]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-outside-workspace' });
  });

  it('目标为文件时拒绝（not-a-directory）', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        { absPaths: [path.join(externalRoot, 'ext-a.ts')], destDirRel: 'src/a.ts' },
      ]),
    );
    expect(r).toMatchObject({ ok: false, error: 'not-a-directory' });
  });

  it('目标目录不存在时拒绝（path-not-found）', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        { absPaths: [path.join(externalRoot, 'ext-a.ts')], destDirRel: 'no-such-dir' },
      ]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-not-found' });
  });

  it('UNC 网络路径拒绝导入（network-path）', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [{ absPaths: ['\\\\server\\share\\ext-a.ts'], destDirRel: '' }]),
    );
    expect(r.ok).toBe(true);
    expect(r.imported).toEqual([]);
    expect(r.skipped).toEqual([{ name: 'ext-a.ts', reason: 'network-path' }]);
  });

  it('源为目标目录自身/祖先时跳过（自嵌套保护）', async () => {
    const r = await workspaceRpc(makeProps('fs:importEntries', [{ absPaths: [mainRoot], destDirRel: 'src' }]));
    expect(r.ok).toBe(true);
    expect(r.imported).toEqual([]);
    expect((r.skipped as Array<{ reason: string }>)[0].reason).toBe('invalid-copy-target');
  });

  it('参考项目默认放行', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        { absPaths: [path.join(externalRoot, 'ext-a.ts')], destDirRel: '', rootKey: refRootKey },
      ]),
    );
    expect(r.ok).toBe(true);
    await expect(fs.readFile(path.join(refRoot, 'ext-a.ts'), 'utf-8')).resolves.toBe('export const extA = 1;\n');
  });

  it('参考项目显式关闭写门禁时返回 path-readonly', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, { agent: { referencesEditable: false } });
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        { absPaths: [path.join(externalRoot, 'ext-a.ts')], destDirRel: '', rootKey: refRootKey },
      ]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
  });
});
