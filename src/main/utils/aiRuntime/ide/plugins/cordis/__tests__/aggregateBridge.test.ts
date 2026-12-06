/**
 * @jest-environment node
 */
// info 聚合桥测试：cordis 贡献注册 → 投影快照（gate 全量透传）→ 插件卸载回收。
// info 门控过滤语义在消费点（RD9）：聚合口为全局快照，激活状态 per-thread，
// info 进程级单值过滤会在多会话激活不同工作流时错误投影，故投影恒全量。
import {
  disposeCordisContributions,
  registerCordisCommand,
  registerCordisSkill,
  registerCordisTool,
} from '../cordisContributionRegistry';
import { projectCordisContributions } from '../aggregateBridge';

afterEach(() => {
  disposeCordisContributions();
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

  it('投影全量透传 gate 标记（过滤由消费点按会话激活执行）', async () => {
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
    registerCordisSkill({
      pluginId: 'flow',
      slug: 'flow-skill',
      name: '流程技能',
      description: 'z',
      content: '# z',
      gate: { kind: 'workflow', id: 'idea' },
    });
    const projected = await projectCordisContributions();
    // info 全量可见：无门控与门控条目都在投影中
    expect(projected.tools.map((tool) => tool.name)).toEqual(['plain_tool', 'flow_tool']);
    // info gate 标记随条目透传：消费点据此按激活工作流过滤
    expect(projected.tools.find((tool) => tool.name === 'flow_tool')?.gate).toEqual({
      kind: 'workflow',
      id: 'idea',
    });
    expect(projected.tools.find((tool) => tool.name === 'plain_tool')?.gate).toBeUndefined();
    expect(projected.skills.find((skill) => skill.slug === 'flow-skill')?.gate).toEqual({
      kind: 'workflow',
      id: 'idea',
    });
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
