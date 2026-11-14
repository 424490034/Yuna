import {
  buildTitleDriftJudgePrompt,
  buildTitleDriftTurns,
  parseTitleDriftVerdict,
  renderTitleDriftContext,
  shouldCheckTitleDrift,
  TITLE_DRIFT_CONTEXT_CHARS,
  TITLE_DRIFT_PROMPT_INTERVAL,
  TITLE_DRIFT_TURN_CHARS,
} from '../titleDriftCore';
import type { TitleDriftSourceMessage } from '../titleDriftCore';

describe('titleDriftCore：窗口裁剪', () => {
  it('从最新向前取轮次并保持时间正序', () => {
    const messages: TitleDriftSourceMessage[] = [
      { role: 'user', text: '旧请求' },
      { role: 'assistant', text: '旧回复' },
      { role: 'user', text: '新请求' },
      { role: 'assistant', text: '新回复' },
    ];
    const turns = buildTitleDriftTurns(messages);
    expect(turns.map((turn) => turn.text)).toEqual(['旧请求', '旧回复', '新请求', '新回复']);
  });

  it('超出字符窗口即停止（至少保留最新一轮）', () => {
    const messages: TitleDriftSourceMessage[] = [
      { role: 'user', text: '甲'.repeat(60) },
      { role: 'user', text: '乙'.repeat(60) },
      { role: 'user', text: '丙'.repeat(60) },
    ];
    const turns = buildTitleDriftTurns(messages, { contextChars: 100, turnChars: 60 });
    expect(turns).toHaveLength(1);
    expect(turns[0].text).toContain('丙');
  });

  it('单轮超长按上限截断', () => {
    const messages: TitleDriftSourceMessage[] = [{ role: 'user', text: '丁'.repeat(2000) }];
    const turns = buildTitleDriftTurns(messages);
    expect(turns[0].text).toHaveLength(TITLE_DRIFT_TURN_CHARS);
  });

  it('窗口内无用户提示时向前补入最近一条用户消息', () => {
    const messages: TitleDriftSourceMessage[] = [
      { role: 'user', text: '用户的原始请求' },
      { role: 'assistant', text: '助手回复一' },
      { role: 'assistant', text: '助手回复二' },
    ];
    const turns = buildTitleDriftTurns(messages, { contextChars: 20, turnChars: 100 });
    expect(turns[0].role).toBe('user');
    expect(turns[0].text).toBe('用户的原始请求');
  });

  it('空消息与纯空白消息被跳过', () => {
    const messages: TitleDriftSourceMessage[] = [
      { role: 'user', text: '   ' },
      { role: 'assistant', text: '有效回复' },
    ];
    const turns = buildTitleDriftTurns(messages);
    expect(turns).toEqual([{ role: 'assistant', text: '有效回复' }]);
  });

  it('渲染上下文含角色前缀，判官提示词含标题与最近对话', () => {
    const recent = [
      { role: 'user' as const, text: '继续修标题漂移' },
      { role: 'assistant' as const, text: '已补判官' },
    ];
    expect(renderTitleDriftContext(recent)).toBe('用户：继续修标题漂移\n\n助手：已补判官');
    const prompt = buildTitleDriftJudgePrompt('  标题漂移判官  ', recent);
    expect(prompt).toContain('【当前标题】\n标题漂移判官');
    expect(prompt).toContain('【最近对话】');
    expect(prompt).toContain('继续修标题漂移');
  });

  it('默认窗口与单轮上限为约定值', () => {
    expect(TITLE_DRIFT_CONTEXT_CHARS).toBe(3000);
    expect(TITLE_DRIFT_TURN_CHARS).toBe(1000);
    expect(TITLE_DRIFT_PROMPT_INTERVAL).toBe(5);
  });
});

describe('titleDriftCore：调度门', () => {
  it('达到间隔才触发；缺省间隔为 5', () => {
    expect(shouldCheckTitleDrift({ userPromptCount: 4, lastCheckedPromptCount: 0 })).toBe(false);
    expect(shouldCheckTitleDrift({ userPromptCount: 5, lastCheckedPromptCount: 0 })).toBe(true);
    expect(shouldCheckTitleDrift({ userPromptCount: 7, lastCheckedPromptCount: 5 })).toBe(false);
    expect(shouldCheckTitleDrift({ userPromptCount: 7, lastCheckedPromptCount: 2 })).toBe(true);
  });

  it('自定义/非法间隔', () => {
    expect(shouldCheckTitleDrift({ userPromptCount: 2, lastCheckedPromptCount: 0, interval: 2 })).toBe(true);
    expect(shouldCheckTitleDrift({ userPromptCount: 1, lastCheckedPromptCount: 0, interval: 0 })).toBe(false);
  });
});

describe('titleDriftCore：判官结论解析', () => {
  it('FITS 系列判为未漂移', () => {
    expect(parseTitleDriftVerdict('FITS')).toBe(false);
    expect(parseTitleDriftVerdict('Yes, still fits.')).toBe(false);
    expect(parseTitleDriftVerdict('符合')).toBe(false);
  });

  it('STALE 系列判为漂移', () => {
    expect(parseTitleDriftVerdict('STALE')).toBe(true);
    expect(parseTitleDriftVerdict('No.')).toBe(true);
    expect(parseTitleDriftVerdict('漂移')).toBe(true);
  });

  it('拟合概率 <0.5 判为漂移，>=0.5 判为贴合', () => {
    expect(parseTitleDriftVerdict('0.2')).toBe(true);
    expect(parseTitleDriftVerdict('0')).toBe(true);
    expect(parseTitleDriftVerdict('0.5')).toBe(false);
    expect(parseTitleDriftVerdict('1.0')).toBe(false);
    expect(parseTitleDriftVerdict('0.9 仍然贴合')).toBe(false);
  });

  it('空白与无法解析返回 undefined', () => {
    expect(parseTitleDriftVerdict('')).toBeUndefined();
    expect(parseTitleDriftVerdict('   ')).toBeUndefined();
    expect(parseTitleDriftVerdict('也许吧')).toBeUndefined();
  });
});
