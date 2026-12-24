// info useThreads 未落库失败轮保留守卫：投影刷新不抹除本地 用户消息 + 失败气泡
import { incomingMissesUnsentFailedRound } from '../../../../../../agent-chat/src/hooks/threadProjectionGuards';
import type { ChatMessage } from '../../../../../../agent-chat/src/types/threadTypes';

/** 构造一条历史消息 */
function msg(role: ChatMessage['role'], content: string): ChatMessage {
  return { role, content };
}

/** 构造失败气泡 */
function failed(content: string): ChatMessage {
  return { role: 'assistant', content, status: 'failed', error: { detail: content, retryable: true } };
}

describe('incomingMissesUnsentFailedRound', () => {
  const history = [msg('user', '旧问题'), msg('assistant', '旧回答')];
  const unsentRound = [...history, msg('user', '新问题'), failed('发送失败')];

  it('投影恰好缺失尾部未落库失败轮时保留 prev', () => {
    expect(incomingMissesUnsentFailedRound(unsentRound, history)).toBe(true);
  });

  it('前缀不全等时不保留（服务端状态不同步，交由投影覆盖）', () => {
    expect(incomingMissesUnsentFailedRound(unsentRound, [msg('user', '别的历史')])).toBe(false);
  });

  it('长度差不是 2 时不保留', () => {
    expect(incomingMissesUnsentFailedRound(unsentRound, [...history, msg('user', '新问题')])).toBe(false);
    expect(incomingMissesUnsentFailedRound(unsentRound, [])).toBe(false);
  });

  it('尾部气泡非失败态时不保留', () => {
    const roundWithNormalTail = [...history, msg('user', '新问题'), msg('assistant', '正常回答')];
    expect(incomingMissesUnsentFailedRound(roundWithNormalTail, history)).toBe(false);
  });
});
