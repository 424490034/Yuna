/**
 * manageSkillTool 测试：
 * 1) 核心动作层（runManageSkillAction）：create 同名手写拒绝 / 正常创建 /
 *    update 手写拒绝、managed 通过 / delete managed 通过 / autolearn 原语边界；
 * 2) 注册门控层（createManageSkillToolEntry + buildIdeToolSet）：
 *    autolearn 开启注册、关闭不注册。
 */
const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry = mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...mockActualSubAgentCore,
  createSubAgentRegistry: () => mockSharedRegistry,
}));

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(),
}));
jest.mock('../providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../skills/SkillManagerService', () => ({
  getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  getYunaWindowKindById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));

import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll } from '@jest/globals';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  createManageSkillToolEntry,
  runManageSkillAction,
  type ManageSkillInput,
} from '../manageSkillTool';
import { isManagedSkillContent } from '../../autolearn/autolearnCore';
import {
  isNameClaimedByAuthoredSkill,
  resetActiveSkillsForTests,
  setActiveSkills,
} from '../../../prompt/skills';
import type { Skill } from '../../../prompt/skillTypes';
import { setSkillRediscoveryHook } from '../ideSkillRediscovery';
import { buildIdeToolSet, type IdeInteractionContext } from '../ideChatService';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../../consts';

/** 构造合法受管技能创建入参 */
function makeCreate(overrides?: Partial<ManageSkillInput>): ManageSkillInput {
  return {
    action: 'create',
    name: 'demo-skill',
    description: '演示技能',
    body: '## 步骤\n- 演示',
    ...overrides,
  };
}

/** 写入手写（authored）技能文件（无 managed 标记） */
function writeAuthoredSkill(root: string, slug: string): void {
  const dir = path.join(root, '.yuna', 'skills', slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${slug}\ndescription: 手写技能\n---\n\n正文\n`,
    'utf8',
  );
}

/** 断言当前工具入参合法集合（typecheck 辅助） */
describe('runManageSkillAction 核心动作', () => {
  let root = '';
  /** 重发现钩子调用次数 */
  let rediscoverCalls: number;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'yuna-manage-skill-'));
    rediscoverCalls = 0;
    setSkillRediscoveryHook(async () => {
      rediscoverCalls += 1;
      return [];
    });
  });

  afterEach(() => {
    setSkillRediscoveryHook(undefined);
    resetActiveSkillsForTests();
    rmSync(root, { recursive: true, force: true });
  });

  it('create 正常创建：落盘 managed 内容并触发重发现', async () => {
    const output = await runManageSkillAction(makeCreate(), root);
    expect(output).toContain('Created');
    expect(output).toContain('demo-skill');
    const raw = readFileSync(path.join(root, '.yuna', 'managed-skills', 'demo-skill', 'SKILL.md'), 'utf8');
    expect(isManagedSkillContent(raw)).toBe(true);
    expect(raw).toContain('## 步骤');
    expect(rediscoverCalls).toBe(1);
  });

  it('create 同名手写技能拒绝（盘上判定），原文件未变', async () => {
    writeAuthoredSkill(root, 'demo-skill');
    const before = readFileSync(
      path.join(root, '.yuna', 'skills', 'demo-skill', 'SKILL.md'),
      'utf8',
    );
    const output = await runManageSkillAction(makeCreate(), root);
    expect(output).toContain('error:');
    expect(output).toContain('authored');
    expect(readFileSync(path.join(root, '.yuna', 'skills', 'demo-skill', 'SKILL.md'), 'utf8')).toBe(
      before,
    );
    expect(rediscoverCalls).toBe(0);
  });

  it('create 同名 authored 技能占用名拒绝（进程快照口径）', async () => {
    const authored: Skill = {
      name: 'snapshot-skill',
      description: '快照技能',
      filePath: path.join(root, 'elsewhere', 'SKILL.md'),
      baseDir: path.join(root, 'elsewhere'),
      source: 'native:user',
      _source: { provider: 'native', level: 'user', path: path.join(root, 'elsewhere') },
    };
    setActiveSkills([authored]);
    expect(isNameClaimedByAuthoredSkill('snapshot-skill')).toBe(true);
    const output = await runManageSkillAction(makeCreate({ name: 'snapshot-skill' }), root);
    expect(output).toContain('error:');
    expect(output).toContain('snapshot-skill');
    expect(existsSync(path.join(root, '.yuna', 'managed-skills', 'snapshot-skill'))).toBe(false);
  });

  it('create/update 缺 description 或 body 时拒绝', async () => {
    const missingBody = await runManageSkillAction(
      { action: 'create', name: 'demo-skill' },
      root,
    );
    expect(missingBody).toContain('error:');
    expect(missingBody).toContain('description');
    const missingDesc = await runManageSkillAction(
      { action: 'update', name: 'demo-skill', body: '正文' },
      root,
    );
    expect(missingDesc).toContain('error:');
    expect(existsSync(path.join(root, '.yuna', 'managed-skills', 'demo-skill'))).toBe(false);
  });

  it('update 手写技能拒绝，原内容未变', async () => {
    writeAuthoredSkill(root, 'demo-skill');
    const before = readFileSync(
      path.join(root, '.yuna', 'skills', 'demo-skill', 'SKILL.md'),
      'utf8',
    );
    const output = await runManageSkillAction(makeCreate({ action: 'update' }), root);
    expect(output).toContain('error:');
    expect(output).toContain('authored');
    expect(readFileSync(path.join(root, '.yuna', 'skills', 'demo-skill', 'SKILL.md'), 'utf8')).toBe(
      before,
    );
  });

  it('update 受管技能通过并重写正文', async () => {
    await runManageSkillAction(makeCreate(), root);
    const output = await runManageSkillAction(
      makeCreate({ action: 'update', body: '## 新正文\n- 更新' }),
      root,
    );
    expect(output).toContain('Updated');
    const raw = readFileSync(path.join(root, '.yuna', 'managed-skills', 'demo-skill', 'SKILL.md'), 'utf8');
    expect(raw).toContain('新正文');
    expect(rediscoverCalls).toBe(2);
  });

  it('delete 受管技能通过并触发重发现；delete 手写技能拒绝', async () => {
    await runManageSkillAction(makeCreate(), root);
    const deleted = await runManageSkillAction(
      { action: 'delete', name: 'demo-skill' },
      root,
    );
    expect(deleted).toContain('Deleted');
    expect(existsSync(path.join(root, '.yuna', 'managed-skills', 'demo-skill'))).toBe(false);
    expect(rediscoverCalls).toBe(2);
    writeAuthoredSkill(root, 'demo-skill');
    const refused = await runManageSkillAction({ action: 'delete', name: 'demo-skill' }, root);
    expect(refused).toContain('error:');
    expect(refused).toContain('手写技能');
    // info 手写技能不受受管删除影响，原文件仍在手写目录
    expect(existsSync(path.join(root, '.yuna', 'skills', 'demo-skill', 'SKILL.md'))).toBe(true);
  });

  it('delete 不存在的技能报错；非法 slug 报错', async () => {
    const missing = await runManageSkillAction({ action: 'delete', name: 'no-such-skill' }, root);
    expect(missing).toContain('error:');
    expect(missing).toContain('不存在');
    const badSlug = await runManageSkillAction(makeCreate({ name: 'Bad Slug!' }), root);
    expect(badSlug).toContain('error:');
    expect(badSlug).toContain('非法');
  });

  it('create 无实质变化时跳过重写且不触发重发现', async () => {
    await runManageSkillAction(makeCreate(), root);
    rediscoverCalls = 0;
    const again = await runManageSkillAction(makeCreate(), root);
    expect(again).toContain('unchanged');
    expect(rediscoverCalls).toBe(0);
  });
});

/** 构造 manage_skill 工具注册条目（autolearn 开关门控） */
describe('createManageSkillToolEntry 注册门控', () => {
  it('autolearn 关闭返回 null 不注册', () => {
    expect(
      createManageSkillToolEntry({ workspaceRoot: 'root', autolearnEnabled: false }),
    ).toBeNull();
  });

  it('autolearn 开启返回条目，name 与执行器绑定工作区根', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'yuna-manage-entry-'));
    try {
      const entry = createManageSkillToolEntry({ workspaceRoot: root, autolearnEnabled: true });
      expect(entry).not.toBeNull();
      expect(entry?.name).toBe('manage_skill');
      const output = await entry?.execute(makeCreate());
      expect(output).toContain('Created');
      expect(existsSync(path.join(root, '.yuna', 'managed-skills', 'demo-skill', 'SKILL.md'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/** 构造主线工具交互上下文（buildIdeToolSet 注册门控集成用） */
function makeInteraction(): IdeInteractionContext {
  return {
    yunaWinId: 'win-manage-skill',
    threadId: 'thread-manage-skill',
    signal: new AbortController().signal,
    confirmWrites: false,
    mistakeLimitEnabled: false,
    mistakeThreshold: 3,
    safety: {
      confirmWrites: false,
      mistakeLimitEnabled: false,
      mistakeThreshold: 3,
      shellPermissionMode: 'always',
      skipSafeShellCommandsConfirm: false,
      shouldAvoidPermissionPrompts: false,
      toolPermissionRules: [],
    },
  };
}

/** buildIdeToolSet 注册门控：autolearn 开关决定 manage_skill 是否进工具面 */
describe('buildIdeToolSet manage_skill 注册门控', () => {
  let workspaceRoot = '';

  beforeAll(() => {
    workspaceRoot = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-manage-toolset-')));
  });

  afterAll(() => {
    getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('autolearn 开启时注册 manage_skill（essential 档 + write 审批档）', async () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { autolearn: { enabled: true } },
    });
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-manage-skill-on',
      makeInteraction(),
    )) as Record<string, unknown>;
    const tool = set['manage_skill'] as
      | {
          loadMode?: string;
          approvalTier: (args: Record<string, unknown>) => string;
          execute: (input: ManageSkillInput) => Promise<string>;
        }
      | undefined;
    expect(tool).toBeDefined();
    expect(tool?.loadMode).toBe('essential');
    expect(tool?.approvalTier({})).toBe('write');
  }, 30_000);

  it('autolearn 关闭时不注册 manage_skill', async () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { autolearn: { enabled: false } },
    });
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-manage-skill-off',
      makeInteraction(),
    )) as Record<string, unknown>;
    expect(set['manage_skill']).toBeUndefined();
  }, 30_000);
});
