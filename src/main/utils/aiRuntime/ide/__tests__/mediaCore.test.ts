/**
 * 媒体内核单测（P-7 零依赖部分）：TTS 播放队列 / STT 端点检测 / 会话导出
 */
import { createTtsPlaybackQueue } from '../voice/ttsPlaybackCore';
import { createSttEndpointDetector } from '../voice/sttRuntimeCore';
import { exportSession, exportSessionSlice } from '../../core/sessionExportCore';

describe('TTS 播放队列', () => {
  it('优先级高者先播，同优先级保持到达顺序', () => {
    const queue = createTtsPlaybackQueue();
    queue.enqueue({ id: '1', text: 'a' });
    queue.enqueue({ id: '2', text: 'b', priority: 5 });
    queue.enqueue({ id: '3', text: 'c' });
    expect(queue.dequeue()?.id).toBe('2');
    expect(queue.dequeue()?.id).toBe('1');
    expect(queue.dequeue()?.id).toBe('3');
  });

  it('播放占用与结束释放', () => {
    const queue = createTtsPlaybackQueue();
    expect(queue.playing).toBe(false);
    queue.begin();
    expect(queue.playing).toBe(true);
    queue.end();
    expect(queue.playing).toBe(false);
  });

  it('中断清空队列', () => {
    const queue = createTtsPlaybackQueue();
    queue.enqueue({ id: '1', text: 'a' });
    queue.begin();
    queue.stop();
    expect(queue.pending()).toEqual([]);
    expect(queue.playing).toBe(false);
  });

  it('已播计数与空队列', () => {
    const queue = createTtsPlaybackQueue();
    expect(queue.dequeue()).toBeUndefined();
    queue.enqueue({ id: '1', text: 'a' });
    queue.dequeue();
    expect(queue.playedCount).toBe(1);
  });
});

describe('STT 端点检测', () => {
  it('语音开始与静音结束后产出边界', () => {
    const detector = createSttEndpointDetector({ frameMs: 100, silenceMs: 300, minSpeechMs: 100 });
    const events = [...detector.push(0.5), ...detector.push(0.5), ...detector.push(0.01), ...detector.push(0.01), ...detector.push(0.01)];
    expect(events[0].type).toBe('speech-start');
    const end = events.find((event) => event.type === 'speech-end');
    expect(end).toBeDefined();
    if (end && end.type === 'speech-end') {
      expect(end.durationMs).toBeGreaterThanOrEqual(100);
    }
  });

  it('过短语音判为噪声丢弃', () => {
    const detector = createSttEndpointDetector({ frameMs: 100, silenceMs: 100, minSpeechMs: 500 });
    detector.push(0.5);
    const events = [detector.push(0.01), detector.push(0.01)].flat();
    expect(events.every((event) => event.type !== 'speech-end')).toBe(true);
  });

  it('flush 在说话中收尾', () => {
    const detector = createSttEndpointDetector({ frameMs: 100, minSpeechMs: 100 });
    detector.push(0.5);
    const events = detector.flush();
    expect(events[0].type).toBe('speech-end');
    expect(detector.speaking).toBe(false);
  });
  it('静音期间不重复产出开始事件', () => {
    const detector = createSttEndpointDetector({ frameMs: 100 });
    const events = [detector.push(0.01), detector.push(0.01)];
    expect(events.flat()).toEqual([]);
  });
});

describe('会话导出', () => {
  const messages = [
    { role: 'user', content: '请帮我看看 <sk-test-abcdefghijklmnopqrstuvwxyz>' },
    { role: 'tool', content: 'x'.repeat(500) },
    { role: 'assistant', content: '好的' },
  ];

  it('Markdown 导出含标题与角色分段', () => {
    const result = exportSession(messages, { title: '测试会话' });
    expect(result.format).toBe('markdown');
    expect(result.text).toContain('# 测试会话');
    expect(result.text).toContain('## 用户');
    expect(result.text).toContain('## 助手');
    expect(result.messageCount).toBe(3);
  });

  it('工具消息默认折叠', () => {
    const result = exportSession(messages);
    expect(result.text).not.toContain('x'.repeat(200));
    expect(result.text).toContain('…');
  });

  it('可保留工具消息全文', () => {
    const result = exportSession(messages, { includeToolContent: true });
    expect(result.text).toContain('x'.repeat(200));
  });

  it('注入脱敏函数后导出内容被脱敏', () => {
    const result = exportSession(messages, {
      anonymize: (text) => text.replace(/sk-[A-Za-z0-9-]+/g, '***'),
    });
    expect(result.text).not.toContain('sk-test-abcdefghijklmnopqrstuvwxyz');
    expect(result.text).toContain('***');
  });

  it('JSON 导出结构可解析', () => {
    const result = exportSession(messages, { format: 'json', title: '标题' });
    const parsed = JSON.parse(result.text) as { title?: string; messages: unknown[] };
    expect(parsed.title).toBe('标题');
    expect(parsed.messages).toHaveLength(3);
  });

  it('片段导出按区间截取', () => {
    const result = exportSessionSlice(messages, { start: 1, end: 3 });
    expect(result.messageCount).toBe(2);
    expect(result.text).toContain('## 助手');
  });
});
