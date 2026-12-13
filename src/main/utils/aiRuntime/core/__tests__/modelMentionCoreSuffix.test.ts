/**
 * @jest-environment node
 */
// info 模型提及速度/思考档位后缀：解析、两种顺序、不支持速度保持字面、派发选择器丢弃 speed

import {
  expandModelMentions,
  mentionDispatchSelector,
  parseModelMentionSelector,
  type ModelMentionCandidate,
} from '../modelMentionCore';
import type { ModelSpeed } from '../serviceTierSpeedCore';

/** 构造可选速度能力的模型条目 */
function entry(
  id: string,
  displayName?: string,
  supportedSpeeds?: readonly ModelSpeed[],
): ModelMentionCandidate {
  return {
    id,
    ...(displayName ? { displayName } : {}),
    ...(supportedSpeeds ? { supportedSpeeds } : {}),
  };
}

const CATALOG: ModelMentionCandidate[] = [
  entry('gpt-5', 'GPT-5', ['fast', 'ultrafast', 'slow', 'std']),
  entry('claude-x', 'Claude X', ['fast', 'std']),
  entry('qwen3:8b', 'Qwen3 8B'),
];

describe('parseModelMentionSelector', () => {
  it('整串命中优先（含冒号条目 id 不被剥离）', () => {
    expect(parseModelMentionSelector('qwen3:8b', CATALOG)).toEqual({ base: 'qwen3:8b' });
    expect(parseModelMentionSelector('gpt-5', CATALOG)).toEqual({ base: 'gpt-5' });
  });

  it('解析 speed 后缀', () => {
    expect(parseModelMentionSelector('gpt-5:fast', CATALOG)).toEqual({
      base: 'gpt-5',
      speed: 'fast',
    });
  });

  it('两种顺序均可解析', () => {
    expect(parseModelMentionSelector('gpt-5:high:fast', CATALOG)).toEqual({
      base: 'gpt-5',
      effort: 'high',
      speed: 'fast',
    });
    expect(parseModelMentionSelector('gpt-5:fast:high', CATALOG)).toEqual({
      base: 'gpt-5',
      effort: 'high',
      speed: 'fast',
    });
  });

  it('模型声明不支持的速度返回 null（保持字面）', () => {
    expect(parseModelMentionSelector('claude-x:slow', CATALOG)).toBeNull();
  });

  it('基础选择器未知返回 null', () => {
    expect(parseModelMentionSelector('nope:fast', CATALOG)).toBeNull();
    expect(parseModelMentionSelector('gpt-5:bogus', CATALOG)).toBeNull();
  });
});

describe('expandModelMentions 后缀归一化', () => {
  it('速度后缀进入展示名并记录 speed', () => {
    const result = expandModelMentions({ text: '用 @model:gpt-5:fast 试', models: CATALOG });
    expect(result.text).toBe('用 <model agent="m1" name="GPT-5 · fast"/> 试');
    expect(result.addedMentions).toEqual([
      { agent: 'm1', selector: 'gpt-5', name: 'GPT-5 · fast', speed: 'fast' },
    ]);
  });

  it('effort + speed 两种顺序产生同一结果', () => {
    const a = expandModelMentions({ text: '@model:gpt-5:high:fast', models: CATALOG });
    const b = expandModelMentions({ text: '@model:gpt-5:fast:high', models: CATALOG });
    expect(a.addedMentions).toEqual([
      { agent: 'm1', selector: 'gpt-5', name: 'GPT-5 · high · fast', thinkingLevel: 'high', speed: 'fast' },
    ]);
    expect(b.addedMentions).toEqual(a.addedMentions);
  });

  it('不支持的速度保持字面且不授权', () => {
    const raw = '用 @model:claude-x:slow 试';
    const result = expandModelMentions({ text: raw, models: CATALOG });
    expect(result.text).toBe(raw);
    expect(result.addedMentions).toEqual([]);
  });

  it('无后缀时行为不变（不附加可选字段）', () => {
    const result = expandModelMentions({ text: '@model:gpt-5', models: CATALOG });
    expect(result.addedMentions).toEqual([
      { agent: 'm1', selector: 'gpt-5', name: 'GPT-5' },
    ]);
  });
});

describe('mentionDispatchSelector', () => {
  it('丢弃 speed 后缀、保留 effort', () => {
    expect(mentionDispatchSelector('gpt-5:high:fast', 'fast')).toBe('gpt-5:high');
    expect(mentionDispatchSelector('gpt-5', undefined)).toBe('gpt-5');
  });
});
