/**
 * workspaceRpc 资源管理器写操作补充测试：
 * - fs:importEntries overwrite 覆盖语义（同名直接替换、不走增量命名）
 * - fs:renameEntry / fs:removeEntry / fs:trashEntry 根目录越界兜底（root-not-allowed）
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import './helpers/messagePortPolyfill';

jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-guard-test-attachments'),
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
import { settingsStore } from '../settingsRpc';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

/** 主项目临时根 */
let mainRoot = '';
/** 仓外源目录 */
let externalRoot = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return { requestBody: { body: { action, args } } } as unknown as Props;
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-guard-test-'));
  mainRoot = path.join(base, 'main-project');
  externalRoot = path.join(base, 'external');
  await fs.mkdir(mainRoot, { recursive: true });
  await fs.mkdir(externalRoot, { recursive: true });
  await fs.writeFile(path.join(externalRoot, 'same.txt'), 'new-content\n');
  await fs.writeFile(path.join(mainRoot, 'same.txt'), 'old-content\n');
  await fs.mkdir(path.join(externalRoot, 'same-dir'), { recursive: true });
  await fs.writeFile(path.join(externalRoot, 'same-dir', 'nested.txt'), 'fresh\n');
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
    root: mainRoot,
    recents: [mainRoot],
    refsByProject: {},
  });
});

afterAll(async () => {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
  settingsStore.delete(StoreStorageKey.IdeYunaSettingsStore);
  await fs.rm(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('fs:importEntries 覆盖白名单', () => {
  it('同名文件列入白名单：保留原名并替换内容（临时名原子替换）', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        {
          absPaths: [path.join(externalRoot, 'same.txt')],
          destDirRel: '',
          overwriteNames: ['same.txt'],
        },
      ]),
    );
    expect(r.ok).toBe(true);
    expect(r.imported).toEqual([{ name: 'same.txt', rel: 'same.txt', isDir: false, overwritten: true }]);
    await expect(fs.readFile(path.join(mainRoot, 'same.txt'), 'utf-8')).resolves.toBe('new-content\n');
  });

  it('同名目录列入白名单：替换旧目录内容且无临时产物残留', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        {
          absPaths: [path.join(externalRoot, 'same-dir')],
          destDirRel: '',
          overwriteNames: ['same-dir'],
        },
      ]),
    );
    expect(r.ok).toBe(true);
    expect((r.imported as Array<{ name: string; isDir?: boolean }>)[0]).toMatchObject({
      name: 'same-dir',
      isDir: true,
    });
    await expect(fs.readFile(path.join(mainRoot, 'same-dir', 'nested.txt'), 'utf-8')).resolves.toBe('fresh\n');
    const names = await fs.readdir(mainRoot);
    expect(names.some((name) => name.startsWith('.yuna-import-'))).toBe(false);
  });

  it('未列入白名单：走增量命名且既有文件保持原内容', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        { absPaths: [path.join(externalRoot, 'same.txt')], destDirRel: '' },
      ]),
    );
    expect(r.ok).toBe(true);
    expect((r.imported as Array<{ name: string }>)[0].name).not.toBe('same.txt');
    // info 未确认的既有条目绝不被替换
    await expect(fs.readFile(path.join(mainRoot, 'same.txt'), 'utf-8')).resolves.toBe('new-content\n');
  });

  it('未列入白名单且增量命名禁用：跳过冲突且不删除既有文件', async () => {
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        {
          absPaths: [path.join(externalRoot, 'same-dir')],
          destDirRel: '',
          incrementalNaming: 'disabled',
        },
      ]),
    );
    expect(r.ok).toBe(true);
    expect(r.imported).toEqual([]);
    expect(r.skipped).toEqual([{ name: 'same-dir', reason: 'name-conflict' }]);
    await expect(fs.readFile(path.join(mainRoot, 'same-dir', 'nested.txt'), 'utf-8')).resolves.toBe('fresh\n');
  });

  it('源与目标同路径：跳过并记录 same-path，文件内容不变', async () => {
    const selfPath = path.join(mainRoot, 'self.txt');
    await fs.writeFile(selfPath, 'self-content\n');
    const r = await workspaceRpc(
      makeProps('fs:importEntries', [
        {
          absPaths: [selfPath],
          destDirRel: '',
          overwriteNames: ['self.txt'],
        },
      ]),
    );
    expect(r.ok).toBe(true);
    expect(r.imported).toEqual([]);
    expect(r.skipped).toEqual([{ name: 'self.txt', reason: 'same-path' }]);
    await expect(fs.readFile(selfPath, 'utf-8')).resolves.toBe('self-content\n');
  });
});

describe('根目录越界兜底', () => {
  /** 归一化后等价根目录的写法 */
  const rootAliases = ['', '.', './', 'a/..'];

  it('fs:renameEntry 拒绝根目录（含归一化写法）', async () => {
    for (const rel of rootAliases) {
      const r = await workspaceRpc(makeProps('fs:renameEntry', [rel, 'renamed']));
      expect(r).toMatchObject({ ok: false, error: 'root-not-allowed' });
    }
    expect(await fs.readFile(path.join(externalRoot, 'same.txt'), 'utf-8')).toBe('new-content\n');
  });

  it('fs:removeEntry 拒绝根目录（含归一化写法）且不删除文件', async () => {
    for (const rel of rootAliases) {
      const r = await workspaceRpc(makeProps('fs:removeEntry', [rel]));
      expect(r).toMatchObject({ ok: false, error: 'root-not-allowed' });
    }
    // info 根守卫生效后工作区目录仍完整
    await expect(fs.stat(mainRoot)).resolves.toBeDefined();
  });

  it('fs:trashEntry 拒绝根目录（含归一化写法）且不移动文件', async () => {
    for (const rel of rootAliases) {
      const r = await workspaceRpc(makeProps('fs:trashEntry', [rel]));
      expect(r).toMatchObject({ ok: false, error: 'root-not-allowed' });
    }
    await expect(fs.stat(mainRoot)).resolves.toBeDefined();
  });
});
