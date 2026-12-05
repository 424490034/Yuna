/**
 * @jest-environment node
 */
/**
 * Gemini 标题 runaway 提醒接线测试
 *
 * ideChatService 依赖过重无法直接加载，按源码契约断言：所有 adaptChatStream
 * 调用都显式传入 geminiHeaderRunReminder，且提醒续跑状态与目录文案接线齐全。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** ideChatService 源码（接线契约数据源） */
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

describe('Gemini 标题 runaway 提醒 · 接线', () => {
  it('存在提醒续跑状态（待注入计数与已用轮次）', () => {
    expect(chatServiceSource).toContain(
      'let pendingGeminiHeaderReminderCount: number | null = null;',
    );
    expect(chatServiceSource).toContain('let geminiReminderRound = 0;');
  });

  it('所有 adaptChatStream 调用均显式传入 geminiHeaderRunReminder', () => {
    const callCount = chatServiceSource.match(/adaptChatStream\(/g)?.length ?? 0;
    const flagCount = chatServiceSource.match(/geminiHeaderRunReminder:/g)?.length ?? 0;
    expect(callCount).toBeGreaterThanOrEqual(5);
    expect(flagCount).toBe(callCount);
  });

  it('Gemini 家族判定通过协议或模型名启用', () => {
    expect(chatServiceSource).toContain("resolution.config.apiProtocol === 'google-gemini'");
    expect(chatServiceSource).toContain('isGeminiModel(resolution.config.modelId)');
  });

  it('提醒续跑挂进抢救重建循环且不累加抢救轮次', () => {
    expect(chatServiceSource).toContain('pendingGeminiHeaderReminderCount !== null ||');
    expect(chatServiceSource).toContain('if (!isGeminiHeaderReminder) {');
    expect(chatServiceSource).toContain('streamSalvageRound += 1;');
  });

  it('提醒文案走提示词目录并携带计数占位', () => {
    expect(chatServiceSource).toContain("'runtime.geminiToolCallReminder'");
    expect(chatServiceSource).toContain('{ count: String(reminderCount) }');
  });

  it('仅无未回工具调用且预算内才挂起提醒', () => {
    expect(chatServiceSource).toContain(
      "evt.reason === 'gemini-header-run' &&\n            openToolCalls.length === 0 &&\n            geminiReminderRound < GEMINI_HEADER_REMINDER_MAX",
    );
  });
});
