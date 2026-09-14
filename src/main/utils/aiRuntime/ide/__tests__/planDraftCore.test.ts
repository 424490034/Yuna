import {
  normalizePlanQuestionArgs,
  normalizePlanDraft,
  renderPlanDraftToolCall,
} from '../chat/planDraftCore';
import { extractRevisionFeedback } from '../team/teamReviewCore';

describe('planDraftCore Plan 模式工具纯核心', () => {
  it('normalizePlanQuestionArgs 强制 3 具体选项 + 1 custom', () => {
    const ok = normalizePlanQuestionArgs({
      question: '选哪种方案？',
      options: ['方案 A', '方案 B', '方案 C'],
    });
    expect(ok).not.toBeNull();
    expect(ok!.options.length).toBe(4);
    expect(ok!.options[3].label).toBe('其他（请填写）');
    // info 用户自带 custom 项时去重补位
    const withCustom = normalizePlanQuestionArgs({
      question: 'q',
      options: ['A', 'B', 'C', '其他'],
    });
    expect(withCustom!.options.filter((o) => o.id === 'custom').length).toBe(1);
    // info 不足 3 个具体选项拒绝
    expect(normalizePlanQuestionArgs({ question: 'q', options: ['A', 'B'] })).toBeNull();
    // info 空问题拒绝
    expect(normalizePlanQuestionArgs({ question: '', options: ['A', 'B', 'C'] })).toBeNull();
    // info 自由输入模式仅 custom
    const free = normalizePlanQuestionArgs({ question: 'q', options: [], freeform: true });
    expect(free!.options).toEqual([{ id: 'custom', label: '其他（请填写）' }]);
  });

  it('normalizePlanDraft 强校验 title/goal/steps/todos', () => {
    const ok = normalizePlanDraft({
      title: '重构登录',
      goal: '拆分登录模块',
      // info steps description 必填（对齐 Async 硬校验）；字符串形式补同文
      implementationSteps: [{ title: '抽离 service', description: '拆出独立认证模块' }, '补测试'],
      todos: [{ content: 'step1', status: 'pending' }],
      filesToChange: [{ path: 'src/login.ts', action: 'Edit' }],
    });
    expect(ok).not.toBeNull();
    expect(ok!.implementationSteps.length).toBe(2);
    expect(ok!.implementationSteps[0].description).toBe('拆出独立认证模块');
    expect(ok!.implementationSteps[1].description).toBe('补测试');
    expect(ok!.todos[0].status).toBe('pending');
    expect(ok!.filesToChange?.[0].action).toBe('Edit');
    // info 缺 steps / 缺 todos / 缺 title 均拒绝
    // info description 缺失的 step 被拒绝（对齐 Async 硬校验）
    expect(normalizePlanDraft({ title: 't', goal: 'g', implementationSteps: [{ title: 's' }], todos: [{ content: 'x' }] })).toBeNull();
    expect(normalizePlanDraft({ title: 't', goal: 'g', implementationSteps: [{ title: 's', description: 'd' }], todos: [] })).toBeNull();
    expect(normalizePlanDraft({ title: '', goal: 'g', implementationSteps: [{ title: 's', description: 'd' }], todos: [{ content: 'x' }] })).toBeNull();
    // info 非法 filesToChange 被过滤为 undefined
    const noFiles = normalizePlanDraft({
      title: 't',
      goal: 'g',
      implementationSteps: [{ title: 's', description: 'd' }],
      todos: [{ content: 'x' }],
      filesToChange: [{ path: '', action: 'Edit' }],
    });
    expect(noFiles!.filesToChange).toBeUndefined();
  });

  it('renderPlanDraftToolCall 产出渲染层可解析的 tool_call 标记', () => {
    const draft = normalizePlanDraft({
      title: 't',
      goal: 'g',
      implementationSteps: ['s1'],
      todos: [{ content: 'x' }],
    })!;
    const marker = renderPlanDraftToolCall(draft);
    expect(marker).toContain('<tool_call tool="plan_submit_draft">');
    const parsed = JSON.parse(marker.replace(/<[^>]+>/g, '')) as Record<string, unknown>;
    expect(parsed.title).toBe('t');
  });

  it('extractRevisionFeedback 剥离 verdict 行保留摘要', () => {
    const review = 'verdict: revision_needed\n登录模块缺少错误处理。\n边界条件未覆盖。';
    expect(extractRevisionFeedback(review)).toBe('登录模块缺少错误处理。\n边界条件未覆盖。');
  });
});
