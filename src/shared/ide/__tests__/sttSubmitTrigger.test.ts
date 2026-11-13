import {
  DEFAULT_STT_SUBMIT_TRIGGER,
  STT_MIN_UTTERANCE_MS,
  STT_MIN_UTTERANCE_RMS,
  countSttWords,
  decideSttUtterance,
  evaluateSttSubmitTrigger,
  normalizeSttSubmitTrigger,
} from '../sttSubmitTrigger';

describe('normalizeSttSubmitTrigger', () => {
  it('非法值回落到默认策略', () => {
    expect(normalizeSttSubmitTrigger(undefined)).toBe(DEFAULT_STT_SUBMIT_TRIGGER);
    expect(normalizeSttSubmitTrigger('always')).toBe(DEFAULT_STT_SUBMIT_TRIGGER);
    expect(normalizeSttSubmitTrigger(1)).toBe(DEFAULT_STT_SUBMIT_TRIGGER);
  });

  it('保留全部合法策略', () => {
    for (const value of ['never', 'release', 'release-complete', 'say-submit'] as const) {
      expect(normalizeSttSubmitTrigger(value)).toBe(value);
    }
  });
});

describe('countSttWords', () => {
  it('拉丁文按空白分词', () => {
    expect(countSttWords('hello world again')).toBe(3);
    expect(countSttWords('  hello   world  ')).toBe(2);
  });

  it('中日韩字符逐字计词', () => {
    expect(countSttWords('继续')).toBe(2);
    expect(countSttWords('你好world')).toBe(3);
  });

  it('空文本计零词', () => {
    expect(countSttWords('   ')).toBe(0);
    expect(countSttWords('.?!')).toBe(0);
  });
});

describe('evaluateSttSubmitTrigger', () => {
  it('空文本永不提交', () => {
    for (const trigger of ['never', 'release', 'release-complete', 'say-submit'] as const) {
      expect(evaluateSttSubmitTrigger({ text: '  ', trigger })).toEqual({
        submit: false,
        trimTrailing: 0,
      });
    }
  });

  it('never 只填入不提交', () => {
    expect(evaluateSttSubmitTrigger({ text: '你好世界', trigger: 'never' })).toEqual({
      submit: false,
      trimTrailing: 0,
    });
  });

  it('release 至少两个词才提交', () => {
    expect(evaluateSttSubmitTrigger({ text: 'hello', trigger: 'release' }).submit).toBe(false);
    expect(evaluateSttSubmitTrigger({ text: 'hello world', trigger: 'release' }).submit).toBe(true);
    expect(evaluateSttSubmitTrigger({ text: '停', trigger: 'release' }).submit).toBe(false);
    expect(evaluateSttSubmitTrigger({ text: '继续', trigger: 'release' }).submit).toBe(true);
  });

  it('release-complete 仅在终止标点结尾时提交', () => {
    expect(
      evaluateSttSubmitTrigger({ text: '帮我检查一下', trigger: 'release-complete' }).submit,
    ).toBe(false);
    expect(
      evaluateSttSubmitTrigger({ text: '帮我检查一下。', trigger: 'release-complete' }).submit,
    ).toBe(true);
    expect(
      evaluateSttSubmitTrigger({ text: 'Check this now!  ', trigger: 'release-complete' }).submit,
    ).toBe(true);
    expect(
      evaluateSttSubmitTrigger({ text: 'really?', trigger: 'release-complete' }).submit,
    ).toBe(true);
  });

  it('say-submit 命中末词后裁掉口令', () => {
    expect(
      evaluateSttSubmitTrigger({ text: '帮我检查一下 submit', trigger: 'say-submit' }),
    ).toEqual({ submit: true, trimTrailing: 7 });
    expect(
      evaluateSttSubmitTrigger({ text: '帮我检查一下，提交。', trigger: 'say-submit' }),
    ).toEqual({ submit: true, trimTrailing: 3 });
    expect(
      evaluateSttSubmitTrigger({ text: 'Submit', trigger: 'say-submit' }).submit,
    ).toBe(false);
  });

  it('say-submit 口令不在末尾时不提交', () => {
    expect(
      evaluateSttSubmitTrigger({ text: 'submit this now', trigger: 'say-submit' }).submit,
    ).toBe(false);
    expect(
      evaluateSttSubmitTrigger({ text: '提交一下这个', trigger: 'say-submit' }).submit,
    ).toBe(false);
  });
});

describe('decideSttUtterance', () => {
  const base = {
    trigger: 'release' as const,
    durationMs: 1200,
    maxRms: 0.2,
  };

  it('空文本丢弃', () => {
    const decision = decideSttUtterance({ ...base, text: '   ' });
    expect(decision.outcome).toBe('discard');
    expect(decision.reason).toBe('empty');
  });

  it('过短录音丢弃并标记原因', () => {
    const decision = decideSttUtterance({
      ...base,
      text: '你好世界',
      durationMs: STT_MIN_UTTERANCE_MS - 1,
    });
    expect(decision.outcome).toBe('discard');
    expect(decision.reason).toBe('too-short');
  });

  it('全程静音丢弃并标记原因', () => {
    const decision = decideSttUtterance({
      ...base,
      text: '你好世界',
      maxRms: STT_MIN_UTTERANCE_RMS - 0.001,
    });
    expect(decision.outcome).toBe('discard');
    expect(decision.reason).toBe('silent');
  });

  it('满足策略时提交并返回裁剪后的文本', () => {
    const decision = decideSttUtterance({
      ...base,
      text: '  帮我检查一下 submit  ',
      trigger: 'say-submit',
    });
    expect(decision.outcome).toBe('submit');
    expect(decision.text).toBe('帮我检查一下');
  });

  it('不满足策略时填入草稿', () => {
    const decision = decideSttUtterance({
      ...base,
      text: '  单字  ',
      trigger: 'release-complete',
    });
    expect(decision.outcome).toBe('insert');
    expect(decision.text).toBe('单字');
  });

  it('release 单字仍填入草稿', () => {
    const decision = decideSttUtterance({ ...base, text: ' 停 ', trigger: 'release' });
    expect(decision.outcome).toBe('insert');
    expect(decision.text).toBe('停');
  });

  it('release-complete 完整句子提交', () => {
    const decision = decideSttUtterance({
      ...base,
      text: ' 帮我检查一下。 ',
      trigger: 'release-complete',
    });
    expect(decision.outcome).toBe('submit');
    expect(decision.text).toBe('帮我检查一下。');
  });

  it('say-submit 只有口令时保留原文填入草稿', () => {
    const decision = decideSttUtterance({ ...base, text: ' submit ', trigger: 'say-submit' });
    expect(decision.outcome).toBe('insert');
    expect(decision.text).toBe('submit');
  });

  it('自定义最短时长与静音阈值生效', () => {
    const decision = decideSttUtterance({
      ...base,
      text: '你好',
      durationMs: 500,
      maxRms: 0.02,
      minDurationMs: 600,
      minRms: 0.03,
    });
    expect(decision.outcome).toBe('discard');
    expect(decision.reason).toBe('too-short');
  });
});
