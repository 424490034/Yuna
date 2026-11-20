/**
 * recallFailureNoticeCore 测试 — 失败提示脱敏、长度有界与连续失败去重
 */
import {
  formatRecallErrorText,
  RECALL_ERROR_MAX_CHARS,
  RECALL_ERROR_NOTICE_COOLDOWN_MS,
  RecallFailureNoticeGate,
  sanitizeRecallErrorText,
} from '../recallFailureNoticeCore';

describe('sanitizeRecallErrorText', () => {
  it('去除终端控制字符并折叠换行/连续空白', () => {
    const text = sanitizeRecallErrorText('embedding failed\u001b[2J\n\tstatus 401');
    expect(text).toBe('embedding failed status 401');
  });

  it('凭据形态被替换为占位符', () => {
    const token = `ghp_${'a'.repeat(30)}`;
    const text = sanitizeRecallErrorText(`request failed with token ${token}`);
    expect(text).not.toContain(token);
    expect(text).toContain('***');
  });

  it('长度有界且截断后仍不含凭据', () => {
    const long = `${'x'.repeat(500)}${`sk-${'b'.repeat(40)}`}`;
    const text = sanitizeRecallErrorText(long);
    expect(text.length).toBeLessThanOrEqual(RECALL_ERROR_MAX_CHARS);
    expect(text).not.toContain('sk-');
    expect(text.endsWith('…')).toBe(true);
  });
});

describe('formatRecallErrorText', () => {
  it('Error 只取 message，不拼接堆栈', () => {
    const error = new Error('recall backend unreachable');
    error.stack = 'SECRET STACK TRACE';
    expect(formatRecallErrorText(error)).toBe('recall backend unreachable');
  });

  it('空错误回退为固定文本', () => {
    expect(formatRecallErrorText('')).toBe('unknown recall error');
    expect(formatRecallErrorText(undefined)).toBe('unknown recall error');
  });
});

describe('RecallFailureNoticeGate', () => {
  it('相同失败在冷却窗口内只提示一次', () => {
    const gate = new RecallFailureNoticeGate();
    expect(gate.shouldNotify('backend down', 1_000)).toBe(true);
    expect(gate.shouldNotify('backend down', 60_000)).toBe(false);
    expect(
      gate.shouldNotify('backend down', 1_000 + RECALL_ERROR_NOTICE_COOLDOWN_MS),
    ).toBe(true);
  });

  it('不同失败仍会提示', () => {
    const gate = new RecallFailureNoticeGate();
    expect(gate.shouldNotify('timeout', 1_000)).toBe(true);
    expect(gate.shouldNotify('unauthorized', 1_001)).toBe(true);
  });

  it('不同凭证原文脱敏后归一为同一提示，冷却期内不重复提示', () => {
    const first = sanitizeRecallErrorText(`request failed with token ghp_${'a'.repeat(30)}`);
    const second = sanitizeRecallErrorText(`request failed with token ghp_${'b'.repeat(30)}`);
    // info 脱敏占位符不含凭据值：不同令牌在同一失败形态下得到相同提示
    expect(first).toBe(second);
    const gate = new RecallFailureNoticeGate();
    expect(gate.shouldNotify(first, 1_000)).toBe(true);
    expect(gate.shouldNotify(second, 2_000)).toBe(false);
  });

  it('去重键容量有界，淘汰最旧键', () => {
    const gate = new RecallFailureNoticeGate({ maxKeys: 2 });
    expect(gate.shouldNotify('a', 1_000)).toBe(true);
    expect(gate.shouldNotify('b', 1_001)).toBe(true);
    expect(gate.shouldNotify('c', 1_002)).toBe(true);
    // info a 已被淘汰：再次出现按新提示放行
    expect(gate.shouldNotify('a', 1_003)).toBe(true);
  });

  it('reset 清空去重状态', () => {
    const gate = new RecallFailureNoticeGate();
    gate.shouldNotify('backend down', 1_000);
    gate.reset();
    expect(gate.shouldNotify('backend down', 1_001)).toBe(true);
  });
});
