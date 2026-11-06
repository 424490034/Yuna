// info unexpectedStopJudgeCore 单测：提示词构造 / 回答解析（YES/NO/概率/非法）
import {
  buildUnexpectedStopJudgePrompt,
  parseUnexpectedStopAnswer,
  UNEXPECTED_STOP_REQUEST_MAX_CHARS,
} from '../unexpectedStopJudgeCore';

describe('buildUnexpectedStopJudgePrompt', () => {
  it('携带原文并说明只需要 token 回答', () => {
    const prompt = buildUnexpectedStopJudgePrompt({ message: 'Let me run the tests next.' });
    expect(prompt).toContain('Let me run the tests next.');
    expect(prompt).toContain('UNEXPECTED STOP');
    expect(prompt).toContain('YES or NO');
  });

  it('携带用户原始请求并截断超长内容', () => {
    const prompt = buildUnexpectedStopJudgePrompt({
      message: '已读取前两个文件，继续读取剩余文件。',
      request: `完成长任务：${'x'.repeat(5_000)}`,
    });
    expect(prompt).toContain('<user_request>');
    expect(prompt).toContain('完成长任务');
    expect(prompt).not.toContain('x'.repeat(UNEXPECTED_STOP_REQUEST_MAX_CHARS + 1));
  });
});

describe('parseUnexpectedStopAnswer', () => {
  it('YES / Y / true / 1 → true', () => {
    expect(parseUnexpectedStopAnswer('YES')).toBe(true);
    expect(parseUnexpectedStopAnswer(' yes ')).toBe(true);
    expect(parseUnexpectedStopAnswer('Y.')).toBe(true);
    expect(parseUnexpectedStopAnswer('true')).toBe(true);
    expect(parseUnexpectedStopAnswer('1')).toBe(true);
  });

  it('NO / N / false / 0 → false', () => {
    expect(parseUnexpectedStopAnswer('NO')).toBe(false);
    expect(parseUnexpectedStopAnswer('n')).toBe(false);
    expect(parseUnexpectedStopAnswer('false')).toBe(false);
    expect(parseUnexpectedStopAnswer('0')).toBe(false);
  });

  it('概率型回答按阈值判定', () => {
    expect(parseUnexpectedStopAnswer('0.9')).toBe(true);
    expect(parseUnexpectedStopAnswer('0.2')).toBe(false);
  });

  it('无法解析 → undefined', () => {
    expect(parseUnexpectedStopAnswer('')).toBeUndefined();
    expect(parseUnexpectedStopAnswer('maybe later')).toBeUndefined();
  });
});
