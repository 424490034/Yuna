/**
 * workspaceRpc fs 通道 rootKey 化 + 参考项目只读门禁测试。
 *
 * 场景矩阵：
 * - 读类通道（listDir/readFile/readTextPreview/listFiles/searchFiles）rootKey 缺省=主项目（旧调用零改动）、参考项目放行
 * - 写类通道（writeFile/renameEntry/removeEntry）主项目放行；参考项目默认 path-readonly；
 *   agent.referencesEditable=true 后放行；越界仍 path-outside-workspace
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info 必须先于 workspaceRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

// info 隔离重依赖链：ideChatService→LspService→p-queue(ESM) 无法被 jest 解析，且本测试仅消费附件常量与 LSP 同步接口
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-rootkey-test-attachments'),
}));
jest.mock('../../../../aiRuntime/ide/lsp/LspService', () => ({
  lspService: { syncDocument: jest.fn(() => Promise.resolve()) },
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

/** 主项目临时根（含 src/a.ts 与子目录） */
let mainRoot = '';
/** 参考项目临时根（含 ref.md） */
let refRoot = '';
/** 参考项目规范化 rootKey（与 normRootKey 一致） */
let refRootKey = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return {
    requestBody: { body: { action, args, yunaWinId: 'win-test' } },
  } as unknown as Props;
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-rootkey-test-'));
  mainRoot = path.join(base, 'main-project');
  refRoot = path.join(base, 'ref-project');
  await fs.mkdir(path.join(mainRoot, 'src'), { recursive: true });
  await fs.mkdir(refRoot, { recursive: true });
  await fs.writeFile(path.join(mainRoot, 'src', 'a.ts'), 'export const a = 1;\n');
  await fs.writeFile(path.join(refRoot, 'ref.md'), '# reference doc\n');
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

describe('fs 读类通道 rootKey 化', () => {
  it('listDir 缺省 rootKey 行为与旧版一致（主项目）', async () => {
    const r = await workspaceRpc(makeProps('fs:listDir', ['']));
    expect(r.ok).toBe(true);
    const entries = (r.entries ?? []) as Array<{ name: string }>;
    expect(entries.some((e) => e.name === 'src')).toBe(true);
  });

  it('listDir 携带参考项目 rootKey 列出参考目录', async () => {
    const r = await workspaceRpc(makeProps('fs:listDir', ['', { rootKey: refRootKey }]));
    expect(r.ok).toBe(true);
    const entries = (r.entries ?? []) as Array<{ name: string }>;
    expect(entries.some((e) => e.name === 'ref.md')).toBe(true);
  });

  it('readFile 参考项目文件可读', async () => {
    const r = await workspaceRpc(makeProps('fs:readFile', ['ref.md', { rootKey: refRootKey }]));
    expect(r.ok).toBe(true);
    expect(r.content).toBe('# reference doc\n');
  });

  it('readTextPreview 参考项目文件可预览（与 maxBytes 同对象传 rootKey）', async () => {
    const r = await workspaceRpc(
      makeProps('fs:readTextPreview', ['ref.md', { rootKey: refRootKey, maxBytes: 1024 }]),
    );
    expect(r.ok).toBe(true);
    expect(r.canReadText).toBe(true);
  });

  it('listFiles / searchFiles 携带参考项目 rootKey', async () => {
    const list = await workspaceRpc(makeProps('workspace:listFiles', [{ rootKey: refRootKey }]));
    expect(list.ok).toBe(true);
    expect((list.paths as string[]).some((p) => p === 'ref.md')).toBe(true);

    const search = await workspaceRpc(
      makeProps('workspace:searchFiles', [{ query: 'ref', rootKey: refRootKey }]),
    );
    expect(search.ok).toBe(true);
    expect((search.items as Array<{ path: string }>).some((i) => i.path === 'ref.md')).toBe(true);
  });

  it('未知 rootKey 拒绝为 path-outside-workspace', async () => {
    const r = await workspaceRpc(makeProps('fs:readFile', ['ref.md', { rootKey: 'd:/nowhere' }]));
    expect(r.ok).toBe(false);
    expect(r.error).toBe('path-outside-workspace');
  });
});

describe('fs 写类通道只读门禁', () => {
  it('主项目写入不受影响（缺省 rootKey 旧语义）', async () => {
    const r = await workspaceRpc(makeProps('fs:writeFile', ['src/b.ts', 'export const b = 2;\n']));
    expect(r.ok).toBe(true);
    await expect(fs.readFile(path.join(mainRoot, 'src', 'b.ts'), 'utf-8')).resolves.toBe(
      'export const b = 2;\n',
    );
  });

  it('参考项目默认只读：writeFile 返回 path-readonly', async () => {
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['ref.md', 'x', '', { rootKey: refRootKey }]),
    );
    expect(r.ok).toBe(false);
    expect(r.error).toBe('path-readonly');
  });

  it('参考项目门禁防参数错位：省略 encoding 位（options 在末位）仍拒绝', async () => {
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['ref.md', 'tampered', { rootKey: refRootKey }]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
  });

  it('参考项目默认只读：removeEntry / renameEntry 返回 path-readonly', async () => {
    const rm = await workspaceRpc(makeProps('fs:removeEntry', ['ref.md', { rootKey: refRootKey }]));
    expect(rm).toMatchObject({ ok: false, error: 'path-readonly' });
    const rn = await workspaceRpc(
      makeProps('fs:renameEntry', ['ref.md', 'renamed.md', { rootKey: refRootKey }]),
    );
    expect(rn).toMatchObject({ ok: false, error: 'path-readonly' });
  });

  it('referencesEditable=true 后参考项目手动写放行', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { referencesEditable: true },
    });
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['ref.md', '# edited\n', '', { rootKey: refRootKey }]),
    );
    expect(r.ok).toBe(true);
    await expect(fs.readFile(path.join(refRoot, 'ref.md'), 'utf-8')).resolves.toBe('# edited\n');
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  });

  it('参考项目内越界仍拒绝（门禁不放松沙箱）', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { referencesEditable: true },
    });
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['../escape.txt', 'x', '', { rootKey: refRootKey }]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-outside-workspace' });
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  });
});
