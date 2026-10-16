/**
 * workspaceRpc fs 通道 rootKey 化 + 参考项目只读门禁测试。
 *
 * 场景矩阵：
 * - 读类通道（listDir/readFile/readTextPreview/listFiles/searchFiles）rootKey 缺省=主项目（旧调用零改动）、参考项目放行
 * - 写类通道（writeFile/renameEntry/removeEntry）主项目放行；参考项目默认 path-readonly；
 *   agent.referencesEditable=true 后放行；越界仍 path-outside-workspace
 * - ext 通道（工作区外文件原地读写）：按绝对路径直读直写、不要求已打开工作区、
 *   不受参考项目只读门禁影响；ext 下的相对路径拒绝（防误读工作区内同名文件）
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
  lspService: { syncDocument: jest.fn(() => Promise.resolve()), warm: jest.fn(() => Promise.resolve()) },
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
  // info watcher 事件防抖后经此广播；本测试不校验广播内容，no-op 以免真实 fs 事件导致套件随机失败
  broadcastToYunaWindows: jest.fn(),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import workspaceRpc from '../workspaceRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { settingsStore } from '../settingsRpc';
import { lspService } from '../../../../aiRuntime/ide/lsp/LspService';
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
    requestBody: { body: { action, args } },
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
  // info 清空 watcher 集合（watchSync 用例建立的真实 fs.watch 句柄会挂住 jest 退出）
  await workspaceRpc(makeProps('fs:watchSync', [[]]));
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

  it('绝对路径在缺省 rootKey 下被拒（文件链接必须按归属根换算，否则编辑器空白）', async () => {
    const absRef = path.join(refRoot, 'ref.md').replace(/\\/g, '/');
    // info 复现空白编辑器根因：绝对路径落到缺省主项目根 → 越界拒绝 → 渲染层写入空内容
    const rejected = await workspaceRpc(makeProps('fs:readFile', [absRef]));
    expect(rejected).toMatchObject({ ok: false, error: 'path-outside-workspace' });
    // info 同一文件按归属根 + 相对路径读取成功：证明「绝对路径 → { rootKey, rel }」换算必要且充分
    const resolved = await workspaceRpc(makeProps('fs:readFile', ['ref.md', { rootKey: refRootKey }]));
    expect(resolved).toMatchObject({ ok: true, content: '# reference doc\n' });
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

  it('参考项目默认放行（referencesEditable 缺省开启）：writeFile 可写', async () => {
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['ref-default.md', 'x', '', { rootKey: refRootKey }]),
    );
    expect(r.ok).toBe(true);
    await expect(fs.readFile(path.join(refRoot, 'ref-default.md'), 'utf-8')).resolves.toBe('x');
  });

  it('参考项目显式 referencesEditable=false 时 writeFile 返回 path-readonly', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { referencesEditable: false },
    });
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['ref.md', 'x', '', { rootKey: refRootKey }]),
    );
    expect(r.ok).toBe(false);
    expect(r.error).toBe('path-readonly');
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  });

  it('参考项目显式关闭门禁防参数错位：省略 encoding 位（options 在末位）仍拒绝', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { referencesEditable: false },
    });
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['ref.md', 'tampered', { rootKey: refRootKey }]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  });

  it('参考项目显式关闭门禁：removeEntry / renameEntry 返回 path-readonly', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { referencesEditable: false },
    });
    const rm = await workspaceRpc(makeProps('fs:removeEntry', ['ref.md', { rootKey: refRootKey }]));
    expect(rm).toMatchObject({ ok: false, error: 'path-readonly' });
    const rn = await workspaceRpc(
      makeProps('fs:renameEntry', ['ref.md', 'renamed.md', { rootKey: refRootKey }]),
    );
    expect(rn).toMatchObject({ ok: false, error: 'path-readonly' });
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  });

  it('参考项目内越界仍拒绝（门禁不放松沙箱）', async () => {
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['../escape.txt', 'x', '', { rootKey: refRootKey }]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-outside-workspace' });
  });
});

describe('fs 新通道（createEntry/trashEntry/copyEntry/moveEntry）', () => {
  afterEach(() => {
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  });

  it('createEntry 多级路径一次创建文件（父目录自动创建）', async () => {
    const r = await workspaceRpc(makeProps('fs:createEntry', ['src/deep/new-file.ts', 'file']));
    expect(r.ok).toBe(true);
    await expect(fs.readFile(path.join(mainRoot, 'src', 'deep', 'new-file.ts'), 'utf-8')).resolves.toBe(
      '',
    );
  });

  it('createEntry 创建目录（含多级）', async () => {
    const r = await workspaceRpc(makeProps('fs:createEntry', ['docs/api/guide', 'dir']));
    expect(r.ok).toBe(true);
    await expect(fs.stat(path.join(mainRoot, 'docs', 'api', 'guide'))).resolves.toMatchObject({
      isDirectory: expect.any(Function),
    });
  });

  it('createEntry 目标已存在拒绝', async () => {
    const r = await workspaceRpc(makeProps('fs:createEntry', ['src/a.ts', 'file']));
    expect(r).toMatchObject({ ok: false, error: 'destination exists' });
  });

  it('createEntry 非法文件名拒绝（非法字符/段尾点/..）', async () => {
    for (const bad of ['a<b.ts', 'bad.', 'x/../y', '']) {
      const r = await workspaceRpc(makeProps('fs:createEntry', [bad, 'file']));
      expect(r.ok).toBe(false);
    }
  });

  it('copyEntry 递归复制目录到另一目录', async () => {
    const r = await workspaceRpc(makeProps('fs:copyEntry', ['src', '', 'src-copy']));
    expect(r.ok).toBe(true);
    await expect(fs.readFile(path.join(mainRoot, 'src-copy', 'a.ts'), 'utf-8')).resolves.toBe(
      'export const a = 1;\n',
    );
  });

  it('copyEntry 目标已存在拒绝', async () => {
    const r = await workspaceRpc(makeProps('fs:copyEntry', ['src/a.ts', '', 'src-copy']));
    expect(r).toMatchObject({ ok: false, error: 'destination exists' });
  });

  it('copyEntry 复制目录进自身子目录拒绝', async () => {
    const r = await workspaceRpc(makeProps('fs:copyEntry', ['src', 'src', 'inner']));
    expect(r).toMatchObject({ ok: false, error: 'invalid-copy-target' });
  });

  it('moveEntry 同根移动后源不存在', async () => {
    const mk = await workspaceRpc(makeProps('fs:createEntry', ['move-src.txt', 'file']));
    expect(mk.ok).toBe(true);
    const r = await workspaceRpc(makeProps('fs:moveEntry', ['move-src.txt', 'src', 'move-dst.txt']));
    expect(r.ok).toBe(true);
    await expect(fs.stat(path.join(mainRoot, 'move-src.txt'))).rejects.toThrow();
    await expect(fs.readFile(path.join(mainRoot, 'src', 'move-dst.txt'), 'utf-8')).resolves.toBe('');
  });

  it('moveEntry 目标已存在拒绝', async () => {
    const r = await workspaceRpc(makeProps('fs:moveEntry', ['src/a.ts', '', 'src-copy']));
    expect(r).toMatchObject({ ok: false, error: 'destination exists' });
  });

  it('trashEntry 将条目移入回收站（electron mock resolve 视为成功）', async () => {
    const mk = await workspaceRpc(makeProps('fs:createEntry', ['trash-me.txt', 'file']));
    expect(mk.ok).toBe(true);
    const r = await workspaceRpc(makeProps('fs:trashEntry', ['trash-me.txt']));
    expect(r.ok).toBe(true);
  });

  it('trashEntry 不存在的路径返回 not found', async () => {
    const r = await workspaceRpc(makeProps('fs:trashEntry', ['no-such-entry.txt']));
    expect(r).toMatchObject({ ok: false, error: 'not found' });
  });

  it('参考项目内新通道默认放行且沙箱不放松', async () => {
    const mk = await workspaceRpc(
      makeProps('fs:createEntry', ['created-in-ref.md', 'file', { rootKey: refRootKey }]),
    );
    expect(mk.ok).toBe(true);
    const escape = await workspaceRpc(
      makeProps('fs:createEntry', ['../escape-by-create.txt', 'file', { rootKey: refRootKey }]),
    );
    expect(escape).toMatchObject({ ok: false });
  });

  it('watchSync 接受 folder 摘要并返回 ok', async () => {
    const warmMock = lspService.warm as unknown as jest.Mock;
    warmMock.mockClear();
    const r = await workspaceRpc(
      makeProps('fs:watchSync', [
        [
          { rootKey: 'main', absPath: mainRoot, exists: true },
          { rootKey: refRootKey, absPath: refRoot, exists: true },
        ],
      ]),
    );
    expect(r.ok).toBe(true);
    // info 打开工作区即预热语言服务：仅取首个存在的根（LSP 单根 last-win，参考项目不触发预热）
    expect(warmMock).toHaveBeenCalledTimes(1);
    expect(warmMock).toHaveBeenCalledWith(mainRoot);
  });
});

describe('fs ext 通道（工作区外文件原地读写）', () => {
  /** 工作区外的同盘目录（临时根目录本身） */
  const outsideDir = (): string => path.dirname(mainRoot);

  afterEach(() => {
    settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  });

  it('readFile ext 按绝对路径读取工作区外文件', async () => {
    const outside = path.join(outsideDir(), 'outside-note.md');
    await fs.writeFile(outside, '# outside\n');
    const r = await workspaceRpc(makeProps('fs:readFile', [outside, { rootKey: 'ext' }]));
    expect(r.ok).toBe(true);
    expect(r.content).toBe('# outside\n');
  });

  it('readFile ext 下相对路径拒绝（不回落工作区解析，防误读同名文件）', async () => {
    await fs.writeFile(path.join(mainRoot, 'ext-rel.md'), 'in-workspace\n');
    const r = await workspaceRpc(makeProps('fs:readFile', ['ext-rel.md', { rootKey: 'ext' }]));
    expect(r).toMatchObject({ ok: false, error: 'path-outside-workspace' });
  });

  it('writeFile ext 原地写回：不产生工作区内副本，且不受参考项目只读门禁影响', async () => {
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, { agent: { referencesEditable: false } });
    const outside = path.join(outsideDir(), 'outside-edit.txt');
    await fs.writeFile(outside, 'before\n');
    const r = await workspaceRpc(makeProps('fs:writeFile', [outside, 'after\n', '', { rootKey: 'ext' }]));
    expect(r.ok).toBe(true);
    await expect(fs.readFile(outside, 'utf-8')).resolves.toBe('after\n');
    await expect(fs.stat(path.join(mainRoot, 'outside-edit.txt'))).rejects.toThrow();
  });

  it('未打开工作区时 ext 通道仍可读写（空窗口拖入文件场景）', async () => {
    workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
    try {
      const outside = path.join(outsideDir(), 'no-workspace.txt');
      await fs.writeFile(outside, 'nw\n');
      const read = await workspaceRpc(makeProps('fs:readFile', [outside, { rootKey: 'ext' }]));
      expect(read.ok).toBe(true);
      expect(read.content).toBe('nw\n');
      const write = await workspaceRpc(
        makeProps('fs:writeFile', [outside, 'nw2\n', '', { rootKey: 'ext' }]),
      );
      expect(write.ok).toBe(true);
      await expect(fs.readFile(outside, 'utf-8')).resolves.toBe('nw2\n');
      // info 无工作区时读类通道保持旧语义（明确 no-workspace，不静默成功）
      const inWorkspace = await workspaceRpc(makeProps('fs:readFile', ['src/a.ts']));
      expect(inWorkspace).toMatchObject({ ok: false, error: 'no-workspace' });
    } finally {
      workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
        root: mainRoot,
        recents: [mainRoot],
        refsByProject: { [mainRoot.replace(/\\/g, '/').toLowerCase()]: [refRoot] },
      });
    }
  });

  it('ext 写入不触发工作区 LSP 文档同步（无归属根）', async () => {
    const lsp = jest.requireMock('../../../../aiRuntime/ide/lsp/LspService').lspService as {
      syncDocument: jest.Mock;
    };
    lsp.syncDocument.mockClear();
    const outside = path.join(outsideDir(), 'outside-lsp.txt');
    const r = await workspaceRpc(makeProps('fs:writeFile', [outside, 'x', '', { rootKey: 'ext' }]));
    expect(r.ok).toBe(true);
    expect(lsp.syncDocument).not.toHaveBeenCalled();
  });

  it('未知 rootKey 传绝对路径仍拒绝（ext 之外沙箱语义不放松）', async () => {
    const outside = path.join(outsideDir(), 'outside-deny.md');
    await fs.writeFile(outside, 'x\n');
    const r = await workspaceRpc(makeProps('fs:readFile', [outside, { rootKey: 'd:/nowhere' }]));
    expect(r).toMatchObject({ ok: false, error: 'path-outside-workspace' });
  });
});
