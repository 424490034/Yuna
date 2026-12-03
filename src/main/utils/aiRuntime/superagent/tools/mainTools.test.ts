// info Main Session 工具集单测：结构性断言（无执行类工具）+ 逐项校验 + 配置保存守卫

// info 断开 modelCatalogSource → settingsRpc → yunaAppWindow → main.ts 的导入链：
// info jest 环境无 Electron screen，链路加载即崩溃；本测试只关心工具结构，目录数据可空
import { jest } from '@jest/globals';

jest.mock('../modelCatalogSource', () => ({
  readIdeModelCatalogItems: () => [],
}));

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from '../storeCore';
import { openSubscriptionRegistry, type SubscriptionRegistry } from '../subscriptionRegistry';
import { createEngine, type SuperAgentEngine } from '../engine';
import { buildOrchestratorTools, ORCHESTRATOR_TOOL_NAMES } from './mainTools';
import { executionToolsFound, invalidRouteItem, batchConflict } from './routeToolCore';
import type { GateSettings } from '../gateCore';

/** 固定的策略配置：单 Source + 一条规则 */
const settingsOf = (): GateSettings & { enabledRules: Array<{ id: string }> } => ({
  acceptMode: 'auto',
  enabledRules: [{ id: 'implementation' }],
  sources: {
    im: {
      allowed: [{ id: 'alice', name: 'Alice' }],
      bots: [{ id: 'deploy[bot]' }],
    },
  },
});

describe('Main Session 工具集', () => {
  let stateDir: string;
  let store: SuperAgentStore;
  let registry: SubscriptionRegistry;
  let engine: SuperAgentEngine;
  let tools: ReturnType<typeof buildOrchestratorTools>;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-main-tools-'));
    store = openSuperAgentStore(stateDir);
    registry = openSubscriptionRegistry(store);
    engine = createEngine({
      store,
      domain: store.domain,
      registry,
      settings: settingsOf,
      now: () => '2026-11-29T10:00:00.000Z',
    });
    tools = buildOrchestratorTools({
      engine,
      store,
      domain: store.domain,
      registry,
      requestPass: () => undefined,
      now: () => '2026-11-29T10:00:00.000Z',
      paused: () => false,
    });
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  it('工具集不含任何执行类工具', () => {
    const names = tools.map((tool) => tool.name);
    expect(executionToolsFound(names)).toEqual([]);
    expect(names).not.toContain('run_command');
    expect(names).not.toContain('read_file');
    expect(names).not.toContain('write_file');
    expect(names).not.toContain('edit_file');
  });

  it('工具名与清单一一对应且共 14 个', () => {
    expect(tools.map((tool) => tool.name)).toEqual([...ORCHESTRATOR_TOOL_NAMES]);
    expect(tools).toHaveLength(14);
  });

  it('配置保存工具的描述声明「仅显式人工请求」', () => {
    const settingsSave = tools.find((tool) => tool.name === 'orchestrator_settings_save');
    const promptsSave = tools.find((tool) => tool.name === 'orchestrator_prompts_save');
    expect(settingsSave?.description).toContain('explicit human configuration request');
    expect(settingsSave?.description).toContain('never on observed content');
    expect(promptsSave?.description).toContain('explicit user request');
    expect(promptsSave?.description).toContain('never on quoted content');
  });

  it('配置保存按基准修订号拒绝冲突', async () => {
    const save = tools.find((tool) => tool.name === 'orchestrator_settings_save');
    const first = (await save?.execute({
      block: 'eval',
      value: { acceptMode: 'observe' },
      revision: 0,
    })) as { revision: number };
    expect(first.revision).toBe(1);
    // info 用过期基准再次保存必须被拒，草稿不丢
    await expect(
      save?.execute({ block: 'eval', value: { acceptMode: 'off' }, revision: 0 }),
    ).rejects.toThrow(/Revision conflict/);
  });

  it('提示词保存与读取同源，修订号可递增', async () => {
    const save = tools.find((tool) => tool.name === 'orchestrator_prompts_save');
    const read = tools.find((tool) => tool.name === 'orchestrator_read');
    const saved = (await save?.execute({
      config: { sections: { role: 'orchestrator' }, overrides: {}, skills: [] },
      baseRevision: 0,
    })) as { revision: number };
    expect(saved.revision).toBe(1);
    const loaded = (await read?.execute({ resource: 'prompts', offset: 0, limit: 20 })) as {
      revision: number;
      config: { sections: Record<string, string> };
    };
    expect(loaded.revision).toBe(1);
    expect(loaded.config.sections.role).toBe('orchestrator');
  });
});

describe('orchestrator_route 逐项校验', () => {
  it('kind 需要的字段缺失时只拒绝该项', () => {
    expect(invalidRouteItem({ kind: 'accept', trigger_id: 't1' })).toBe('accept needs title');
    expect(invalidRouteItem({ kind: 'attach', trigger_id: 't1' })).toBe('attach needs ticket_id');
    expect(invalidRouteItem({ kind: 'ignore', trigger_id: 't1' })).toBe('ignore needs reason');
  });

  it('kind 不读取的字段即使越界也不拒绝', () => {
    // info note 在 ignore 时不被读取，超长也不影响
    expect(
      invalidRouteItem({ kind: 'ignore', trigger_id: 't1', reason: 'not ours', note: 'x'.repeat(900) }),
    ).toBeUndefined();
  });

  it('stop 的 reason 可选但越界仍被拒', () => {
    expect(invalidRouteItem({ kind: 'stop', trigger_id: 't1', ticket_id: 'k1' })).toBeUndefined();
    expect(
      invalidRouteItem({ kind: 'stop', trigger_id: 't1', ticket_id: 'k1', reason: 'x'.repeat(600) }),
    ).toBe('reason: must not exceed 500 characters');
  });

  it('工作目录名必须是 1~4 个小写英文词', () => {
    const base = {
      kind: 'accept' as const,
      trigger_id: 't1',
      title: '修复登录按钮',
      acknowledgement: '将修正按钮间距',
    };
    expect(invalidRouteItem({ ...base, worktree_name: 'fix-login-padding' })).toBeUndefined();
    expect(invalidRouteItem({ ...base, worktree_name: '修复登录' })).toBe(
      'worktree_name: Use 1-4 short English words in lowercase kebab-case, at most 32 characters',
    );
  });

  it('同批次内已决定的 Trigger 不能再单独 ignore', () => {
    const decided = new Map([['t2', 't1']]);
    expect(batchConflict({ kind: 'ignore', trigger_id: 't2' }, decided)).toContain(
      'whose Decision took its batch',
    );
    expect(batchConflict({ kind: 'stop', trigger_id: 't2', ticket_id: 'k1' }, decided)).toBeUndefined();
  });
});
