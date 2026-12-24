// 持久思考档（persistent）测试：等级识别保留 + 徽标/强度文案以 ∞ 表示

import { coerceThinkingLevel } from '../../../../../../agent-chat/src/types/ipcTypes';
import { messagesZhCN } from '../../../../../../agent-chat/src/i18n/messages.zh-CN';
import { messagesEn } from '../../../../../../agent-chat/src/i18n/messages.en';

describe('persistent 思考档', () => {
  it('coerceThinkingLevel 保留 persistent（不再回退 high）', () => {
    expect(coerceThinkingLevel('persistent')).toBe('persistent');
    expect(coerceThinkingLevel('PERSISTENT')).toBe('persistent');
  });

  it('中文徽标与强度文案以 ∞ 表示', () => {
    expect(messagesZhCN['thinking.badge.persistent']).toBe('∞');
    expect(messagesZhCN['thinking.effort.persistent']).toBe('∞');
  });

  it('英文徽标与强度文案以 ∞ 表示', () => {
    expect(messagesEn['thinking.badge.persistent']).toBe('∞');
    expect(messagesEn['thinking.effort.persistent']).toBe('∞');
  });
});
