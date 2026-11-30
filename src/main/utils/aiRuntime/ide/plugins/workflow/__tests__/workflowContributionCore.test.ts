/**
 * @jest-environment node
 */
/**
 * workflowContributionCore 单元测试：声明解析、状态行渲染、初始化过滤。
 */
import {
  buildWorkflowViews,
  listActivatableWorkflows,
  parseWorkflowContribution,
  renderStatusLine,
  type WorkflowContribution,
} from '../workflowContributionCore';

/** 构造来源参数 */
const SOURCE = { pluginId: 'plugin-idea', installDir: '/plugins/idea' };

describe('parseWorkflowContribution', () => {
  it('未声明时返回空结论且不报错', () => {
    expect(parseWorkflowContribution({ raw: undefined, ...SOURCE })).toEqual({
      workflow: null,
      errors: [],
    });
  });

  it('完整声明解析出全部字段', () => {
    const parsed = parseWorkflowContribution({
      raw: {
        id: 'idea',
        name: 'Idea 工作流',
        description: '双星开发流程',
        trigger: 'idea',
        phases: ['open', 'design', 'build'],
        statusInjection: { template: 'workflow={id} phase={phase} change={change}', recoverHint: 'read skill://x' },
        activationPrompt: '首轮注入正文',
        skillsDir: './skills',
        hooksFile: './hooks/hooks.json',
      },
      ...SOURCE,
    });
    expect(parsed.errors).toEqual([]);
    expect(parsed.workflow).toMatchObject({
      id: 'idea',
      name: 'Idea 工作流',
      description: '双星开发流程',
      trigger: 'idea',
      phases: ['open', 'design', 'build'],
      activationPrompt: '首轮注入正文',
      skillsDir: './skills',
      hooksFile: './hooks/hooks.json',
    });
    expect(parsed.workflow?.statusInjection).toEqual({
      template: 'workflow={id} phase={phase} change={change}',
      recoverHint: 'read skill://x',
    });
  });

  it('id 与 phases 必填，缺失即报错不产出', () => {
    expect(parseWorkflowContribution({ raw: { phases: ['open'] }, ...SOURCE })).toEqual({
      workflow: null,
      errors: ['contribution.workflow.id 缺失'],
    });
    expect(parseWorkflowContribution({ raw: { id: 'demo' }, ...SOURCE })).toEqual({
      workflow: null,
      errors: ['contribution.workflow.phases 必须是非空数组'],
    });
  });

  it('id 格式非法报错', () => {
    const parsed = parseWorkflowContribution({ raw: { id: 'IdeaFlow', phases: ['a'] }, ...SOURCE });
    expect(parsed.workflow).toBeNull();
    expect(parsed.errors[0]).toContain('id 非法');
  });

  it('非对象声明报错', () => {
    expect(parseWorkflowContribution({ raw: 'bad', ...SOURCE })).toEqual({
      workflow: null,
      errors: ['contribution.workflow 必须是对象'],
    });
    expect(parseWorkflowContribution({ raw: ['x'], ...SOURCE }).errors).toHaveLength(1);
  });

  it('trigger 缺省回落 id；name 缺省回落 id', () => {
    const parsed = parseWorkflowContribution({ raw: { id: 'flow-a', phases: ['go'] }, ...SOURCE });
    expect(parsed.workflow?.trigger).toBe('flow-a');
    expect(parsed.workflow?.name).toBe('flow-a');
  });

  it('setup 声明解析：probe 模式与超时归一', () => {
    const parsed = parseWorkflowContribution({
      raw: {
        id: 'codegraph',
        phases: ['init'],
        setup: {
          required: true,
          steps: [
            { id: 'probe', mode: 'probe', command: 'codegraph --version', timeoutMs: 5000 },
            { command: 'codegraph install --yes', timeoutMs: 120000 },
            { command: 'codegraph init -i' },
          ],
        },
      },
      ...SOURCE,
    });
    expect(parsed.workflow?.setup?.required).toBe(true);
    expect(parsed.workflow?.setup?.steps).toHaveLength(3);
    expect(parsed.workflow?.setup?.steps[0]).toEqual({
      id: 'probe',
      mode: 'probe',
      command: 'codegraph --version',
      timeoutMs: 5000,
    });
    // info 缺省步骤 id 按序号生成，缺省超时取 120s
    expect(parsed.workflow?.setup?.steps[2].id).toBe('step-3');
    expect(parsed.workflow?.setup?.steps[2].timeoutMs).toBe(120000);
  });

  it('setup.steps 非数组时报错且不产出 setup', () => {
    const parsed = parseWorkflowContribution({
      raw: { id: 'demo', phases: ['a'], setup: { steps: 'bad' } },
      ...SOURCE,
    });
    expect(parsed.workflow?.setup).toBeNull();
    expect(parsed.errors[0]).toContain('setup.steps');
  });
});

describe('renderStatusLine', () => {
  it('替换全部占位符并折叠空白', () => {
    expect(
      renderStatusLine('workflow={id}  phase={phase}  change={change}', {
        id: 'idea',
        trigger: 'idea',
        phase: 'build',
        change: 'feat-x',
      }),
    ).toBe('workflow=idea phase=build change=feat-x');
  });

  it('缺失占位值渲染为空串', () => {
    expect(renderStatusLine('workflow={id} phase={phase}', { id: 'idea', trigger: 'idea' })).toBe(
      'workflow=idea phase=',
    );
  });
});

describe('buildWorkflowViews / listActivatableWorkflows', () => {
  /** 造两个工作流贡献 */
  const workflows: WorkflowContribution[] = [
    {
      id: 'idea',
      name: 'Idea',
      description: null,
      trigger: 'idea',
      phases: ['open'],
      statusInjection: null,
      activationPrompt: null,
      skillsDir: null,
      hooksFile: null,
      setup: null,
      pluginId: 'p1',
      installDir: '/p1',
    },
    {
      id: 'other',
      name: 'Other',
      description: 'x',
      trigger: 'other',
      phases: ['a'],
      statusInjection: null,
      activationPrompt: null,
      skillsDir: null,
      hooksFile: null,
      setup: null,
      pluginId: 'p2',
      installDir: '/p2',
    },
  ];

  it('初始化状态按清单命中，保持输入顺序', () => {
    const views = buildWorkflowViews(workflows, new Set(['idea']));
    expect(views.map((view) => [view.id, view.initialized])).toEqual([
      ['idea', true],
      ['other', false],
    ]);
  });

  it('# 菜单只列已初始化工作流', () => {
    const views = buildWorkflowViews(workflows, new Set(['idea']));
    expect(listActivatableWorkflows(views).map((view) => view.id)).toEqual(['idea']);
  });

  it('无初始化清单时菜单为空', () => {
    expect(listActivatableWorkflows(buildWorkflowViews(workflows, new Set()))).toEqual([]);
  });
});
