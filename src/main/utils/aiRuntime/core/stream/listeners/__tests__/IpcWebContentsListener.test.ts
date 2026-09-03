// info IpcWebContentsListener 单元测试
// info 核心契约：done 后 listener 保持存活（steer/agent-session 链式续跑的 carried
// info listeners 依赖 done 后重新挂载收事件）；error/paused 终态自杀保持不变

import type { WebContents } from 'electron';
import { IpcWebContentsListener } from '../IpcWebContentsListener';
import type {
  StreamChunkPayload,
  StreamDonePayload,
  StreamErrorPayload,
} from '../../types';

// info 构造 mock WebContents（捕获 send 载荷）
function createMockSender(sent: Array<{ channel: string; payload: unknown }>): WebContents {
  return {
    id: 1,
    isDestroyed: () => false,
    send: jest.fn((channel: string, payload: unknown) => {
      sent.push({ channel, payload });
    }),
  } as unknown as WebContents;
}

// info 统一流 listener 契约测试
describe('IpcWebContentsListener', () => {
  it('done 后 listener 保持存活（链式续跑 carried 前提）', () => {
    const sent: Array<{ channel: string; payload: unknown }> = [];
    const sender = createMockSender(sent);
    const listener = new IpcWebContentsListener(sender, 'edge:conv-1');

    const payload: StreamDonePayload = {
      topicId: 'edge:conv-1',
      executionId: 'default',
      finalMessage: { role: 'assistant', content: '回复' },
    };
    listener.onDone(payload);

    // info done 通道已发送
    expect(sent.some((e) => e.channel === 'edge-ai-stream:done')).toBe(true);
    // info done 不终结 listener 生命周期（随流终态清除释放）
    expect(listener.isAlive()).toBe(true);
  });

  it('error 后 listener 自杀（无链式场景保持原语义）', () => {
    const sent: Array<{ channel: string; payload: unknown }> = [];
    const listener = new IpcWebContentsListener(createMockSender(sent), 'edge:conv-1');

    const payload: StreamErrorPayload = {
      topicId: 'edge:conv-1',
      executionId: 'default',
      error: new Error('boom'),
    };
    listener.onError(payload);

    expect(listener.isAlive()).toBe(false);
  });

  it('paused 后 listener 自杀（无链式场景保持原语义）', () => {
    const sent: Array<{ channel: string; payload: unknown }> = [];
    const listener = new IpcWebContentsListener(createMockSender(sent), 'edge:conv-1');

    const payload: StreamDonePayload = {
      topicId: 'edge:conv-1',
      executionId: 'default',
      finalMessage: { role: 'assistant', content: '' },
    };
    listener.onPaused(payload);

    expect(listener.isAlive()).toBe(false);
  });

  it('text-delta 经 coalescing 转发（text-start/delta/end 协议）', () => {
    jest.useFakeTimers();
    try {
      const sent: Array<{ channel: string; payload: unknown }> = [];
      const listener = new IpcWebContentsListener(createMockSender(sent), 'edge:conv-1');

      const payload: StreamChunkPayload = {
        topicId: 'edge:conv-1',
        executionId: 'default',
        chunk: { type: 'text-delta', content: '你好' },
      };
      listener.onChunk(payload);
      // info coalescing 窗口（16ms）内未 flush
      expect(sent).toHaveLength(1); // 仅 text-start
      jest.advanceTimersByTime(20);

      const types = sent.map((e) => {
        const p = e.payload as { chunk?: { type: string } };
        return p.chunk?.type;
      });
      expect(types).toContain('text-start');
      expect(types).toContain('text-delta');
    } finally {
      jest.useRealTimers();
    }
  });
});
