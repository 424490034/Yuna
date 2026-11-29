/**
 * @jest-environment node
 */
// info 聚合桥测试：cordis 贡献注册 → 投影快照 → 门控过滤 → 插件卸载回收。
import {
  disposeCordisContributions,
  registerCordisCommand,
  registerCordisSkill,
  registerCordisTool,
} from '../cordisContributionRegistry';
import {
  getActiveWorkflowGate,
  projectCordisContributions,
  setActiveWorkflowGate,
} from '../aggregateBridge';

afterEach(() => {
  disposeCordisContributions();
  setActiveWorkflowGate(null);
});

describe('cordis 贡献聚合桥', () => {
  it('注册工具后投影可见，回收后消失', async () => {
    const off = registerCordisTool({
      pluginId: 'demo',
      name: 'todo_write',
      description: '写入待办',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    });
    const projected = await projectCordisContributions();
    expect(projected.tools.map((tool) => tool.name)).toContain('todo_write');

    off();
    const after = await projectCordisContributions();
    expect(after.tools.map((tool) => tool.name)).not.toContain('todo_write');
  });

  it('注册命令与技能后投影可见', async () => {
    registerCordisCommand({
      pluginId: 'demo',
      slash: 'todo',
      name: '待办',
      description: '待办命令',
      body: '列出待办：{{args}}',
      invocation: 'prompt',
    });
    registerCordisSkill({
      pluginId: 'demo',
      slug: 'todo-helper',
      name: '待办助手',
      description: '协助管理待办',
      content: '# 待办助手',
    });
    const projected = await projectCordisContributions();
    expect(projected.commands.map((command) => command.slash)).toContain('todo');
    expect(projected.skills.map((skill) => skill.slug)).toContain('todo-helper');
  });

  it('同一插件重复注册同名工具时报错（fail-loud）', () => {
    registerCordisTool({
      pluginId: 'demo',
      name: 'dup_tool',
      description: 'x',
      inputSchema: { type: 'object' },
    });
    expect(() =>
      registerCordisTool({
        pluginId: 'demo',
        name: 'dup_tool',
        description: 'y',
        inputSchema: { type: 'object' },
      }),
    ).toThrow(/already registered/i);
  });

  it('无门控条目在未激活工作流时可见，门控条目被过滤', async () => {
    registerCordisTool({
      pluginId: 'plain',
      name: 'plain_tool',
      description: 'x',
      inputSchema: { type: 'object' },
    });
    registerCordisTool({
      pluginId: 'flow',
      name: 'flow_tool',
      description: 'y',
      inputSchema: { type: 'object' },
      gate: { kind: 'workflow', id: 'idea' },
    });
    const projected = await projectCordisContributions();
    expect(projected.tools.map((tool) => tool.name)).toEqual(['plain_tool']);
  });

  it('激活工作流后对应门控条目可见，切换到其他工作流后再次隐藏', async () => {
    registerCordisSkill({
      pluginId: 'flow',
      slug: 'flow-skill',
      name: '流程技能',
      description: 'z',
      content: '# z',
      gate: { kind: 'workflow', id: 'idea' },
    });
    setActiveWorkflowGate('idea');
    expect(getActiveWorkflowGate()).toBe('idea');
    const active = await projectCordisContributions();
    expect(active.skills.map((skill) => skill.slug)).toEqual(['flow-skill']);

    setActiveWorkflowGate('other');
    const other = await projectCordisContributions();
    expect(other.skills.map((skill) => skill.slug)).toEqual([]);
  });

  it('插件整体卸载后其全部贡献被回收', async () => {
    registerCordisTool({
      pluginId: 'multi',
      name: 'm_tool',
      description: 'x',
      inputSchema: { type: 'object' },
    });
    registerCordisCommand({
      pluginId: 'multi',
      slash: 'mcmd',
      name: 'm',
      description: 'm',
      body: 'm',
      invocation: 'prompt',
    });
    disposeCordisContributions('multi');
    const projected = await projectCordisContributions();
    expect(projected.tools).toEqual([]);
    expect(projected.commands).toEqual([]);
  });
});
