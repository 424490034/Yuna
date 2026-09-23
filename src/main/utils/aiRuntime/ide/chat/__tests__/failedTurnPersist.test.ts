/**
 * 失败轮兜底持久化回归测试
 *
 * 模型调用起步即失败（如 400 无任何产出）时，主进程需落一条终态 assistant 错误消息：
 * 否则线程末条仍是 user，threadListSummary.isAwaitingReply 恒为 true → 侧栏会话永久 loading。
 */
import {
  buildFailedTurnStructuredContent,
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
} from '../structuredAssistantCore';
import {
  clearSummaryCacheForTests,
  summarizeThreadForSidebar,
  type SummaryInputMessage,
} from '../../../../nodeServer/server/ideAsync/threadListSummary';

describe('失败轮兜底持久化', () => {
  beforeEach(() => {
    clearSummaryCacheForTests();
  });

  it('buildFailedTurnStructuredContent 生成合法结构化 text 载荷', () => {
    const raw = buildFailedTurnStructuredContent('Bad Request (400)');
    expect(isStructuredAssistantMessage(raw)).toBe(true);
    const parsed = parseAgentAssistantPayload(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.parts).toHaveLength(1);
    const part = parsed!.parts[0];
    expect(part.type).toBe('text');
    if (part.type === 'text') {
      expect(part.text).toBe('Bad Request (400)');
    }
  });

  it('末条为失败轮 assistant 错误消息时 isAwaitingReply 翻转为 false', () => {
    const user: SummaryInputMessage = { role: 'user', content: '帮我调一下模型' };
    const errorAssistant: SummaryInputMessage = {
      role: 'assistant',
      content: buildFailedTurnStructuredContent('Bad Request (400)'),
    };
    const s = summarizeThreadForSidebar({
      id: 'thread-1',
      messages: [user, errorAssistant],
    });
    expect(s.isAwaitingReply).toBe(false);
  });
});
