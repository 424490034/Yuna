/**
 * @jest-environment node
 */
// info Plan 模式提示词深度契约：目录提示词与代码 fallback 必须同时具备
// info 「执行规格/决策完整/验证/假设/禁止引用」深度约束，且保留 plan_submit_draft 流程。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info 目录提示词（优先注入源）
const planPromptSource = readFileSync(
  join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'resources', 'builtin-prompts', 'mode', 'plan.md'),
  'utf8',
);
// info 代码 fallback（目录缺失时注入源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

describe('Plan 模式提示词深度', () => {
  it('目录提示词包含执行规格与决策完整约束', () => {
    expect(planPromptSource).toContain('执行规格');
    expect(planPromptSource).toContain('决策完整');
  });

  it('目录提示词包含事实落地、验证与假设兜底', () => {
    expect(planPromptSource).toContain('事实必须落地');
    expect(planPromptSource).toContain('验证');
    expect(planPromptSource).toContain('假设');
    expect(planPromptSource).toContain('回落方案');
  });

  it('目录提示词包含禁止项并保留 plan_submit_draft 流程', () => {
    expect(planPromptSource).toContain('禁止引用');
    expect(planPromptSource).toContain('plan_submit_draft');
    expect(planPromptSource).toContain('恰好一次');
  });

  it('代码 fallback 同步深度约束', () => {
    expect(chatServiceSource).toContain('计划即执行规格');
    expect(chatServiceSource).toContain('决策完整');
    expect(chatServiceSource).toContain('plan_submit_draft');
  });
});
