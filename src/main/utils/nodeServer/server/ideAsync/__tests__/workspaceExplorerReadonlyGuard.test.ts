/**
 * 主进程只读 glob 门禁测试：
 * 写操作 RPC 透传 readonlyGlobs 时，目标/源命中 include 且未命中 exclude 必须拒绝；
 * include 为空不启用，复制只读取源放行，移动只读取源拒绝。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import './helpers/messagePortPolyfill';

jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-readonly-test-attachments'),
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

import workspaceRpc from '../workspaceRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

/** RPC 入参类型 */
type Props = Parameters<typeof workspaceRpc>[0];

/** 只读 glob 载荷类型 */
type ReadonlyGlobsPayload = { include: string[]; exclude: string[] };

/** 主项目临时根 */
let mainRoot = '';
/** 仓外源目录 */
let externalRoot = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return { requestBody: { body: { action, args } } } as unknown as Props;
}

/** 构造写操作 options（携带只读 glob） */
function guardOptions(readonlyGlobs: ReadonlyGlobsPayload): { readonlyGlobs: ReadonlyGlobsPayload } {
  return { readonlyGlobs };
}

/** 文件是否存在的安全判定 */
async function exists(abs: string): Promise<boolean> {
  try {
    await fs.stat(abs);
    return true;
  } catch {
    return false;
  }
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-readonly-test-'));
  mainRoot = path.join(base, 'main-project');
  externalRoot = path.join(base, 'external');
  await fs.mkdir(path.join(mainRoot, 'secret'), { recursive: true });
  await fs.mkdir(path.join(mainRoot, 'docs'), { recursive: true });
  await fs.mkdir(externalRoot, { recursive: true });
  await fs.writeFile(path.join(mainRoot, 'secret', 'a.txt'), 'secret-content\n');
  await fs.writeFile(path.join(mainRoot, 'docs', 'a.md'), 'docs-content\n');
  await fs.writeFile(path.join(mainRoot, 'plain.txt'), 'plain-content\n');
  await fs.writeFile(path.join(externalRoot, 'incoming.txt'), 'incoming-content\n');
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: mainRoot,
    recents: [mainRoot],
    refsByProject: {},
  });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  await fs.rm(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('写入文件只读门禁', () => {
  it('目标自身命中 include：拒绝写入且不落盘', async () => {
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['secret/new.txt', 'x', undefined, guardOptions({ include: ['secret/**'], exclude: [] })]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
    await expect(exists(path.join(mainRoot, 'secret', 'new.txt'))).resolves.toBe(false);
  });

  it('祖先目录命中 include：后代同样拒绝写入', async () => {
    const r = await workspaceRpc(
      makeProps('fs:writeFile', [
        'secret/deep/nested.txt',
        'x',
        undefined,
        guardOptions({ include: ['secret'], exclude: [] }),
      ]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
  });

  it('exclude 命中时豁免只读', async () => {
    const allowed = await workspaceRpc(
      makeProps('fs:writeFile', [
        'docs/a.md',
        'updated\n',
        undefined,
        guardOptions({ include: ['**/*.md'], exclude: ['docs/**'] }),
      ]),
    );
    expect(allowed).toMatchObject({ ok: true });
    await expect(fs.readFile(path.join(mainRoot, 'docs', 'a.md'), 'utf-8')).resolves.toBe('updated\n');
    const blocked = await workspaceRpc(
      makeProps('fs:writeFile', [
        'root.md',
        'x',
        undefined,
        guardOptions({ include: ['**/*.md'], exclude: ['docs/**'] }),
      ]),
    );
    expect(blocked).toMatchObject({ ok: false, error: 'path-readonly' });
  });

  it('include 为空时不启用只读', async () => {
    const r = await workspaceRpc(
      makeProps('fs:writeFile', ['secret/free.txt', 'ok\n', undefined, guardOptions({ include: [], exclude: [] })]),
    );
    expect(r).toMatchObject({ ok: true });
    await expect(fs.readFile(path.join(mainRoot, 'secret', 'free.txt'), 'utf-8')).resolves.toBe('ok\n');
  });
});

describe('新建/重命名/删除只读门禁', () => {
  it('新建目标命中 include：拒绝创建', async () => {
    const r = await workspaceRpc(
      makeProps('fs:createEntry', ['secret/created.txt', 'file', guardOptions({ include: ['secret/**'], exclude: [] })]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
    await expect(exists(path.join(mainRoot, 'secret', 'created.txt'))).resolves.toBe(false);
  });

  it('重命名为命中 include 的新路径：拒绝改名', async () => {
    const r = await workspaceRpc(
      makeProps('fs:renameEntry', [
        'plain.txt',
        'blocked.txt',
        guardOptions({ include: ['blocked.txt'], exclude: [] }),
      ]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
    await expect(exists(path.join(mainRoot, 'plain.txt'))).resolves.toBe(true);
    await expect(exists(path.join(mainRoot, 'blocked.txt'))).resolves.toBe(false);
  });

  it('删除目标命中 include：拒绝删除且文件保留', async () => {
    const r = await workspaceRpc(
      makeProps('fs:removeEntry', ['secret/a.txt', guardOptions({ include: ['secret/**'], exclude: [] })]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
    await expect(exists(path.join(mainRoot, 'secret', 'a.txt'))).resolves.toBe(true);
  });
});

describe('移动/复制只读门禁', () => {
  it('移动只读源：拒绝并返回 source-readonly', async () => {
    const r = await workspaceRpc(
      makeProps('fs:moveEntry', [
        'secret/a.txt',
        '',
        'moved.txt',
        guardOptions({ include: ['secret/**'], exclude: [] }),
      ]),
    );
    expect(r).toMatchObject({ ok: false, error: 'source-readonly' });
    await expect(exists(path.join(mainRoot, 'secret', 'a.txt'))).resolves.toBe(true);
    await expect(exists(path.join(mainRoot, 'moved.txt'))).resolves.toBe(false);
  });

  it('复制只读源：允许放行并完成复制', async () => {
    const r = await workspaceRpc(
      makeProps('fs:copyEntry', [
        'secret/a.txt',
        '',
        'copy.txt',
        guardOptions({ include: ['secret/**'], exclude: [] }),
      ]),
    );
    expect(r).toMatchObject({ ok: true });
    await expect(fs.readFile(path.join(mainRoot, 'copy.txt'), 'utf-8')).resolves.toBe('secret-content\n');
  });

  it('复制到只读目标目录：拒绝并返回 path-readonly', async () => {
    const r = await workspaceRpc(
      makeProps('fs:copyEntry', [
        'plain.txt',
        'secret',
        'copied.txt',
        guardOptions({ include: ['secret/**'], exclude: [] }),
      ]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
    await expect(exists(path.join(mainRoot, 'secret', 'copied.txt'))).resolves.toBe(false);
  });
});

describe('导入只读门禁', () => {
  it('导入目标目录命中 include：拒绝导入', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        {
          absPaths: [path.join(externalRoot, 'incoming.txt')],
          destDirRel: 'secret',
          readonlyGlobs: { include: ['secret'], exclude: [] },
        },
      ]),
    );
    expect(r).toMatchObject({ ok: false, error: 'path-readonly' });
    await expect(exists(path.join(mainRoot, 'secret', 'incoming.txt'))).resolves.toBe(false);
  });
});
