/**
 * fs:listDir 软链接标识测试：
 * - 软链接目录必须上报 symlink=true 且按目标类型判定 isDirectory（Windows junction 同样归入软链接）
 * - 普通条目不带 symlink 字段
 * - 软链接文件在平台允许创建时同样上报；Windows 无创建权限时跳过文件断言
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info 必须先于 workspaceRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

// info 隔离重依赖链：与 workspaceFsRootKey 测试同口径的依赖桩
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-symlink-test-attachments'),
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
  broadcastToYunaWindows: jest.fn(),
}));
jest.mock('../../../utils/getAppToolPath', () => ({
  getSoftwareInfo: jest.fn(() => null),
}));

import workspaceRpc from '../workspaceRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof workspaceRpc>[0];

/** 主项目临时根 */
let mainRoot = '';
/** 软链接文件是否创建成功（Windows 无权限时为 false） */
let fileLinkCreated = false;

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return { requestBody: { body: { action, args } } } as unknown as Props;
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-symlink-test-'));
  mainRoot = path.join(base, 'main-project');
  await fs.mkdir(path.join(mainRoot, 'real-dir'), { recursive: true });
  await fs.writeFile(path.join(mainRoot, 'plain.txt'), 'plain\n');
  // info 目录软链优先 symlink，Windows 无权限时回落 junction（同样被 Dirent 识别为软链接）
  try {
    await fs.symlink(path.join(mainRoot, 'real-dir'), path.join(mainRoot, 'link-dir'), 'dir');
  } catch {
    await fs.symlink(path.join(mainRoot, 'real-dir'), path.join(mainRoot, 'link-dir'), 'junction');
  }
  // info 文件软链在 Windows 常因权限失败：失败时跳过对应断言
  try {
    await fs.symlink(path.join(mainRoot, 'plain.txt'), path.join(mainRoot, 'link-file.txt'), 'file');
    fileLinkCreated = true;
  } catch {
    fileLinkCreated = false;
  }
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

describe('fs:listDir 软链接标识', () => {
  it('软链接目录上报 symlink=true 且 isDirectory=true', async () => {
    const r = await workspaceRpc(makeProps('fs:listDir', ['']));
    expect(r.ok).toBe(true);
    const entries = (r.entries ?? []) as Array<{ name: string; symlink?: boolean; isDirectory: boolean }>;
    expect(entries.find((e) => e.name === 'link-dir')).toMatchObject({ symlink: true, isDirectory: true });
  });

  it('普通条目不带 symlink 字段', async () => {
    const r = await workspaceRpc(makeProps('fs:listDir', ['']));
    const entries = (r.entries ?? []) as Array<{ name: string; symlink?: boolean }>;
    const plain = entries.find((e) => e.name === 'plain.txt');
    expect(plain).toBeTruthy();
    expect(plain).not.toHaveProperty('symlink');
  });

  it('软链接文件在可创建平台上上报 symlink=true 且 isDirectory=false', async () => {
    if (!fileLinkCreated) {
      // info Windows 无创建权限：按平台能力跳过断言
      return;
    }
    const r = await workspaceRpc(makeProps('fs:listDir', ['']));
    const entries = (r.entries ?? []) as Array<{ name: string; symlink?: boolean; isDirectory: boolean }>;
    expect(entries.find((e) => e.name === 'link-file.txt')).toMatchObject({ symlink: true, isDirectory: false });
  });
});
