/**
 * 计划模式单测
 *
 * 覆盖：状态结构、标题归一化与计划定位、自动保存独占认领、
 * 计划读取保护匹配、计划正文交接。
 */
import {
  createPlanModeState,
  enterPlanMode,
  exitPlanMode,
  isPlanModeEnabled,
  setPlanReentry,
  setPlanWorkflow,
} from '../planStateCore';
import {
  humanizePlanTitle,
  normalizePlanTitle,
  planFileUrlForSlug,
  resolveApprovedPlan,
  resolvePlanTitle,
} from '../planApprovalCore';
import {
  autosaveApprovedPlan,
  planSaveFileName,
  resolvePlanAutosaveDir,
  type PlanAutosaveFs,
} from '../planAutosaveCore';
import { createPlanReadMatcher, readTargetsPlan } from '../planProtectionCore';
import { loadOverallPlanReference, renderPlanHandoff } from '../planHandoffCore';

describe('计划模式状态', () => {
  it('创建后默认关闭并保留计划路径', () => {
    const state = createPlanModeState('local://PLAN.md');
    expect(state.enabled).toBe(false);
    expect(state.planFilePath).toBe('local://PLAN.md');
    expect(isPlanModeEnabled(state)).toBe(false);
  });

  it('进入/退出切换开关', () => {
    const entered = enterPlanMode(createPlanModeState('local://PLAN.md'));
    expect(isPlanModeEnabled(entered)).toBe(true);
    const exited = exitPlanMode(entered);
    expect(isPlanModeEnabled(exited)).toBe(false);
    expect(exited.reentry).toBeUndefined();
  });

  it('工作流与重入可设置', () => {
    const state = setPlanReentry(setPlanWorkflow(createPlanModeState('p'), 'iterative'), true);
    expect(state.workflow).toBe('iterative');
    expect(state.reentry).toBe(true);
  });
});

describe('计划标题与批准', () => {
  it('标题归一化为安全文件名', () => {
    expect(normalizePlanTitle('My Feature Plan')).toEqual({
      title: 'My-Feature-Plan',
      fileName: 'My-Feature-Plan.md',
    });
  });

  it('空标题与含路径分隔符的标题被拒绝', () => {
    expect(() => normalizePlanTitle('  ')).toThrow();
    expect(() => normalizePlanTitle('a/b')).toThrow();
    expect(() => normalizePlanTitle('../x')).toThrow();
  });

  it('标题解析按 显式 → 一级标题 → 文件名 → 默认 顺序', () => {
    expect(
      resolvePlanTitle({ suppliedTitle: 'Given', planContent: '# Heading\n', planFilePath: 'local://x-plan.md' })
        .source,
    ).toBe('supplied');
    expect(
      resolvePlanTitle({ planContent: '# Heading\n', planFilePath: 'local://x-plan.md' }).source,
    ).toBe('heading');
    expect(resolvePlanTitle({ planContent: 'no heading', planFilePath: 'local://x-plan.md' }).source).toBe(
      'filename',
    );
    expect(resolvePlanTitle({ planContent: '', planFilePath: '' }).source).toBe('default');
  });

  it('人性化标题与 slug URL', () => {
    expect(humanizePlanTitle('my-feature')).toBe('My feature');
    expect(planFileUrlForSlug('my-feature')).toBe('local://my-feature-plan.md');
  });

  it('批准时优先用解析出的 slug 定位计划', async () => {
    const plan = await resolveApprovedPlan({
      suppliedTitle: 'My Feature',
      statePlanFilePath: 'local://PLAN.md',
      readPlan: async (url) => (url === 'local://My-Feature-plan.md' ? '# My Feature\n正文' : null),
    });
    expect(plan.planFilePath).toBe('local://My-Feature-plan.md');
    expect(plan.title).toBe('My-Feature');
  });

  it('slug 未命中时回退到状态路径', async () => {
    const plan = await resolveApprovedPlan({
      statePlanFilePath: 'local://PLAN.md',
      readPlan: async (url) => (url === 'local://PLAN.md' ? '正文' : null),
    });
    expect(plan.planFilePath).toBe('local://PLAN.md');
  });

  it('全部候选缺失时抛出可读错误', async () => {
    await expect(
      resolveApprovedPlan({ statePlanFilePath: 'local://PLAN.md', readPlan: async () => null }),
    ).rejects.toThrow('未找到计划文件');
  });
});

describe('计划自动保存', () => {
  it('文件名大写并追加 _PLAN', () => {
    expect(planSaveFileName('my feature')).toBe('MY_FEATURE_PLAN.md');
    expect(planSaveFileName('plan')).toBe('PLAN.md');
  });

  it('超长标题按词边界截断', () => {
    const name = planSaveFileName('a'.repeat(10).concat('_', 'b'.repeat(40)));
    expect(name.length).toBeLessThanOrEqual(32 + '_PLAN.md'.length);
  });

  it('目录解析支持相对与缺省', () => {
    expect(resolvePlanAutosaveDir(undefined, 'D:/ws')).toContain('.plans');
    expect(resolvePlanAutosaveDir('plans', 'D:/ws')).toContain('plans');
  });

  it('禁用或正文为空时不保存', async () => {
    expect(await autosaveApprovedPlan({ enabled: false, cwd: 'c', title: 't', planContent: 'x' })).toBeNull();
    expect(await autosaveApprovedPlan({ enabled: true, cwd: 'c', title: 't', planContent: '  ' })).toBeNull();
  });

  it('同名冲突时用独占创建依次尝试后缀', async () => {
    const written: string[] = [];
    let failFirst = true;
    const fsImpl: PlanAutosaveFs = {
      mkdir: async () => undefined,
      writeFile: async (file, _content, options) => {
        expect(options.flag).toBe('wx');
        if (failFirst) {
          failFirst = false;
          const error = new Error('exists') as Error & { code?: string };
          error.code = 'EEXIST';
          throw error;
        }
        written.push(file);
      },
    };
    const saved = await autosaveApprovedPlan({
      enabled: true,
      cwd: 'D:/ws',
      title: 'topic',
      planContent: '# plan',
      fsImpl,
    });
    expect(saved).toContain('TOPIC_PLAN-1.md');
    expect(written).toHaveLength(1);
  });
});

describe('计划读取保护', () => {
  it('规范别名与当前计划路径均命中', () => {
    expect(readTargetsPlan('local:/PLAN.md', 'local://PLAN.md')).toBe(true);
    expect(readTargetsPlan('local://PLAN.md:1-20', 'local://PLAN.md')).toBe(true);
    expect(readTargetsPlan('local://other.md', 'local://PLAN.md')).toBe(false);
  });

  it('匹配器按取值时求值（批准后即时生效）', () => {
    let planPath = 'local://PLAN.md';
    const matcher = createPlanReadMatcher(() => planPath);
    expect(matcher('local://PLAN.md')).toBe(true);
    planPath = 'local://feature-plan.md';
    expect(matcher('local://feature-plan.md')).toBe(true);
    // info 规范别名始终受保护，其它路径不命中
    expect(matcher('local://other.md')).toBe(false);
  });
});

describe('计划交接', () => {
  it('读取计划正文并渲染交接文本', async () => {
    const reference = await loadOverallPlanReference({
      planReferencePath: 'local://PLAN.md',
      readPlan: async () => '# 计划\n步骤一',
    });
    expect(reference?.content).toContain('步骤一');
    expect(renderPlanHandoff(reference!)).toContain('local://PLAN.md');
  });

  it('计划模式中不交接', async () => {
    const reference = await loadOverallPlanReference({
      planReferencePath: 'local://PLAN.md',
      readPlan: async () => '正文',
      planModeEnabled: true,
    });
    expect(reference).toBeUndefined();
  });

  it('内容为空或不存在时不交接', async () => {
    expect(
      await loadOverallPlanReference({ planReferencePath: 'local://PLAN.md', readPlan: async () => null }),
    ).toBeUndefined();
    expect(
      await loadOverallPlanReference({ planReferencePath: 'local://PLAN.md', readPlan: async () => '   ' }),
    ).toBeUndefined();
  });
});
