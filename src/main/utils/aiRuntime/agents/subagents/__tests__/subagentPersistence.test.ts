/**
 * @jest-environment node
 */
// info subagentPersistence 测试 — 验证 migrateAgentConfig 旧字段映射到新字段逻辑

// info migrateAgentConfig 为纯函数，无外部依赖，无需 mock

import { migrateAgentConfig } from '../subagentPersistence';

describe('migrateAgentConfig', () => {
  // ─── 基础字段迁移 ───

  it('保留基础字段（id/name/source）', () => {
    const result = migrateAgentConfig({
      id: 'custom:test',
      name: 'Test Agent',
      source: 'custom',
    });
    expect(result.id).toBe('custom:test');
    expect(result.name).toBe('Test Agent');
    expect(result.source).toBe('custom');
  });

  it('基础字段缺失时使用空字符串默认值', () => {
    const result = migrateAgentConfig({});
    expect(result.id).toBe('');
    expect(result.name).toBe('');
    expect(result.source).toBe('custom');
  });

  // ─── Basic Tab 迁移 ───

  it('avatar 默认值为 🤖', () => {
    const result = migrateAgentConfig({});
    expect(result.avatar).toBe('🤖');
  });

  it('description 默认值为空字符串', () => {
    const result = migrateAgentConfig({});
    expect(result.description).toBe('');
  });

  it('systemPrompt 优先使用新字段', () => {
    const result = migrateAgentConfig({ systemPrompt: '新提示词', instructions: '旧指令' });
    expect(result.systemPrompt).toBe('新提示词');
  });

  it('systemPrompt 缺失时回退到旧字段 instructions', () => {
    const result = migrateAgentConfig({ instructions: '旧指令' });
    expect(result.systemPrompt).toBe('旧指令');
  });

  it('modelRef 默认值为 null', () => {
    const result = migrateAgentConfig({});
    expect(result.modelRef).toBeNull();
  });

  it('permissionMode 默认值为 default', () => {
    const result = migrateAgentConfig({});
    expect(result.permissionMode).toBe('default');
  });

  // ─── callableAsSubagent 迁移 ───

  it('callableAsSubagent 优先使用新字段', () => {
    const result = migrateAgentConfig({ callableAsSubagent: false });
    expect(result.callableAsSubagent).toBe(false);
  });

  it('callableAsSubagent 缺失时，allowedCallers 非空数组 → true', () => {
    const result = migrateAgentConfig({ allowedCallers: ['agent1', 'agent2'] });
    expect(result.callableAsSubagent).toBe(true);
  });

  it('callableAsSubagent 缺失时，allowedCallers 空数组 → false', () => {
    const result = migrateAgentConfig({ allowedCallers: [] });
    expect(result.callableAsSubagent).toBe(false);
  });

  it('callableAsSubagent 缺失时，allowedCallers 非数组 → false', () => {
    const result = migrateAgentConfig({ allowedCallers: 'all' });
    expect(result.callableAsSubagent).toBe(false);
  });

  it('callableAsSubagent 和 allowedCallers 都缺失 → true', () => {
    const result = migrateAgentConfig({});
    expect(result.callableAsSubagent).toBe(true);
  });

  // ─── Tools Tab 迁移 ───

  it('disabledTools 默认值为空数组', () => {
    const result = migrateAgentConfig({});
    expect(result.disabledTools).toEqual([]);
  });

  it('disabledTools 保留新字段值', () => {
    const result = migrateAgentConfig({ disabledTools: ['tool1', 'tool2'] });
    expect(result.disabledTools).toEqual(['tool1', 'tool2']);
  });

  it('mcps 优先使用新字段', () => {
    const result = migrateAgentConfig({ mcps: ['server-a', 'server-b'] });
    expect(result.mcps).toEqual(['server-a', 'server-b']);
  });

  it('mcps 缺失时，mcpMode=disabled 且 mcpServers 存在 → 空数组', () => {
    const result = migrateAgentConfig({ mcpServers: ['server-a'], mcpMode: 'disabled' });
    expect(result.mcps).toEqual([]);
  });

  it('mcps 缺失时，mcpMode≠disabled 且 mcpServers 存在 → 使用 mcpServers', () => {
    const result = migrateAgentConfig({ mcpServers: ['server-a', 'server-b'], mcpMode: 'auto' });
    expect(result.mcps).toEqual(['server-a', 'server-b']);
  });

  it('mcps 和 mcpServers 都缺失 → 空数组', () => {
    const result = migrateAgentConfig({});
    expect(result.mcps).toEqual([]);
  });

  // ─── skills / skillPaths 白名单保留 ───

  it('skills 数组原样保留', () => {
    const result = migrateAgentConfig({ skills: ['edge-*', 'demo'] });
    expect(result.skills).toEqual(['edge-*', 'demo']);
  });

  it('skills 逗号分隔字符串解析为数组', () => {
    const result = migrateAgentConfig({ skills: 'edge-*, demo ,' });
    expect(result.skills).toEqual(['edge-*', 'demo']);
  });

  it('skills 未声明时保持 undefined（继承全部）', () => {
    const result = migrateAgentConfig({});
    expect(result.skills).toBeUndefined();
  });

  it('skills 空数组保持空数组（不加载任何技能）', () => {
    const result = migrateAgentConfig({ skills: [] });
    expect(result.skills).toEqual([]);
  });

  it('skillPaths 数组与逗号分隔字符串均保留', () => {
    expect(migrateAgentConfig({ skillPaths: ['./a', './b'] }).skillPaths).toEqual(['./a', './b']);
    expect(migrateAgentConfig({ skillPaths: './a, ./b' }).skillPaths).toEqual(['./a', './b']);
  });

  // ─── 其他字段 ───

  it('保留 envVars 字段', () => {
    const result = migrateAgentConfig({ envVars: { KEY: 'value' } });
    expect(result.envVars).toEqual({ KEY: 'value' });
  });

  it('envVars 默认值为空对象', () => {
    const result = migrateAgentConfig({});
    expect(result.envVars).toEqual({});
  });

  it('保留 whenToCall 字段', () => {
    const result = migrateAgentConfig({ whenToCall: '当需要测试时' });
    expect(result.whenToCall).toBe('当需要测试时');
  });

  it('保留 createdAt/updatedAt 时间戳', () => {
    const ts = 1700000000000;
    const result = migrateAgentConfig({ createdAt: ts, updatedAt: ts });
    expect(result.createdAt).toBe(ts);
    expect(result.updatedAt).toBe(ts);
  });

  // ─── 完整迁移示例 ───

  it('完整旧格式迁移到新格式', () => {
    const oldConfig = {
      id: 'custom:legacy',
      name: 'Legacy Agent',
      source: 'custom',
      avatar: '🤖',
      description: '旧版 Agent',
      instructions: '旧版系统提示词',
      modelRef: 'gpt-4',
      permissionMode: 'acceptEdits',
      allowedCallers: ['main-agent'],
      whenToCall: '当需要执行旧任务时',
      mcpServers: ['server-a'],
      mcpMode: 'auto',
      envVars: { KEY: 'value' },
      createdAt: 1700000000000,
    };
    const result = migrateAgentConfig(oldConfig);
    expect(result).toEqual({
      id: 'custom:legacy',
      name: 'Legacy Agent',
      source: 'custom',
      avatar: '🤖',
      description: '旧版 Agent',
      systemPrompt: '旧版系统提示词',
      modelRef: 'gpt-4',
      planModelRef: null,
      smallModelRef: null,
      permissionMode: 'acceptEdits',
      callableAsSubagent: true,
      apiCallable: false,
      heartbeatEnabled: false,
      heartbeatInterval: undefined,
      whenToCall: '当需要执行旧任务时',
      memory: undefined,
      disabledTools: [],
      mcps: ['server-a'],
      skills: undefined,
      skillPaths: undefined,
      envVars: { KEY: 'value' },
      maxTurns: undefined,
      createdAt: 1700000000000,
      updatedAt: undefined,
    });
  });
});