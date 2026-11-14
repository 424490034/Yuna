/**
 * workspaceRpc `fs:importEntries` 重名增量命名策略测试。
 *
 * 场景矩阵：
 * - simple：沿用 `a - copy.ts` / `a - copy 2.ts`
 * - smart：`a.ts` → `a.1.ts` → `a.2.ts`，目录同规则
 * - disabled：重名不自动改名，按 name-conflict 跳过且不覆盖既有条目
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info 必须先于 workspaceRpc 依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

// info 隔离重依赖链：ideChatService→LspService→p-queue(ESM) 无法被 jest 解析，且本测试仅消费附件常量与 LSP 同步接口
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/ws-naming-test-attachments'),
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

/** 主项目临时根 */
let mainRoot = '';
/** 仓外源目录 */
let externalRoot = '';

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
  return {
    requestBody: { body: { action, args } },
  } as unknown as Props;
}

/** 单源导入（可指定命名策略） */
function importOne(absPath: string, destDirRel: string, incrementalNaming?: string) {
  return workspaceRpc(
    makeProps('fs:importEntries', [
      {
        absPaths: [absPath],
        destDirRel,
        ...(incrementalNaming ? { incrementalNaming } : {}),
      },
    ]),
  );
}

beforeAll(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-naming-test-'));
  mainRoot = path.join(base, 'main-project');
  externalRoot = path.join(base, 'external');
  await fs.mkdir(path.join(mainRoot, 'src'), { recursive: true });
  await fs.mkdir(path.join(externalRoot, 'src'), { recursive: true });
  await fs.writeFile(path.join(externalRoot, 'a.ts'), 'export const a = 1;\n');
  await fs.writeFile(path.join(externalRoot, 'src', 'nested.txt'), 'nested\n');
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

describe('fs:importEntries smart 策略', () => {
  it('文件重名按扩展名前递增序号', async () => {
    await expect(fs.writeFile(path.join(mainRoot, 'src', 'a.ts'), 'origin\n')).resolves.toBeUndefined();
    const first = await importOne(path.join(externalRoot, 'a.ts'), 'src', 'smart');
    expect((first.imported as Array<{ name: string }>)[0].name).toBe('a.1.ts');
    const second = await importOne(path.join(externalRoot, 'a.ts'), 'src', 'smart');
    expect((second.imported as Array<{ name: string }>)[0].name).toBe('a.2.ts');
    await expect(fs.readFile(path.join(mainRoot, 'src', 'a.ts'), 'utf-8')).resolves.toBe('origin\n');
  });

  it('目录重名同样按序号避让', async () => {
    await fs.mkdir(path.join(mainRoot, 'src2'), { recursive: true });
    await fs.mkdir(path.join(mainRoot, 'src2', 'src'), { recursive: true });
    const r = await importOne(path.join(externalRoot, 'src'), 'src2', 'smart');
    expect((r.imported as Array<{ name: string }>)[0].name).toBe('src.1');
    await expect(fs.readFile(path.join(mainRoot, 'src2', 'src.1', 'nested.txt'), 'utf-8')).resolves.toBe(
      'nested\n',
    );
  });
});

describe('fs:importEntries disabled 策略', () => {
  it('重名不自动改名，按 name-conflict 跳过且不覆盖', async () => {
    await fs.mkdir(path.join(mainRoot, 'dm'), { recursive: true });
    // info 首次导入无冲突：按原名落地
    const first = await importOne(path.join(externalRoot, 'a.ts'), 'dm', 'disabled');
    expect(first.imported).toEqual([{ name: 'a.ts', rel: 'dm/a.ts', isDir: false }]);
    // info 二次导入冲突：不生成副本名，按 name-conflict 跳过
    const conflict = await importOne(path.join(externalRoot, 'a.ts'), 'dm', 'disabled');
    expect(conflict.imported).toEqual([]);
    expect(conflict.skipped).toEqual([{ name: 'a.ts', reason: 'name-conflict' }]);
    await expect(fs.readFile(path.join(mainRoot, 'dm', 'a.ts'), 'utf-8')).resolves.toBe(
      'export const a = 1;\n',
    );
  });
});
