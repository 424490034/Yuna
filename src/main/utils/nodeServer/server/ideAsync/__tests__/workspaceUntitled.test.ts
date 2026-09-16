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
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import fsSync from 'node:fs';
import workspaceRpc from '../workspaceRpc';
import { workspaceStore, readWorkspaceSnapshotV2 } from '../workspaceSnapshot';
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
    // info 主项目写 "."；参考项目为同盘符相对路径
    expect(content.folders[0]).toEqual({ path: '.', name: path.basename(mainRoot) });
    expect(content.folders[1].path).toBe('ref');
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.untitledConfigPath).toBeNull();
    expect(snapshot.recents).toContain(savedPath);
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
    const snapshot = readWorkspaceSnapshotV2();
    expect(snapshot.refsByProject[path.resolve(base).replace(/\\/g, '/').toLowerCase()]).toEqual([
      path.resolve(refRoot),
    ]);
    expect(snapshot.recents).toContain(wsFile);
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
