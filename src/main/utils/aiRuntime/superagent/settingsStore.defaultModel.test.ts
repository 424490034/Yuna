// info Super-agent 默认模型设置单测：execution 组 KV 读取与非法值兜底

import { readExecutionDefaultModelOf } from './settingsStore';
import type { SuperAgentDomainStore } from './domainStore';

/** 构造最小 KV 域存储桩 */
function makeDomainStub(kv: Record<string, string>): SuperAgentDomainStore {
  return {
    getValue: (key: string) => kv[key],
    setValue: (key: string, value: string) => {
      kv[key] = value;
    },
  } as unknown as SuperAgentDomainStore;
}

describe('readExecutionDefaultModelOf', () => {
  it('未保存执行组时返回空串', () => {
    const domain = makeDomainStub({});
    expect(readExecutionDefaultModelOf(domain)).toBe('');
  });

  it('读取 execution 组的 defaultModel', () => {
    const domain = makeDomainStub({
      'settings.execution': JSON.stringify({ defaultModel: 'model-abc' }),
    });
    expect(readExecutionDefaultModelOf(domain)).toBe('model-abc');
  });

  it('值两侧空白被裁剪', () => {
    const domain = makeDomainStub({
      'settings.execution': JSON.stringify({ defaultModel: '  model-abc  ' }),
    });
    expect(readExecutionDefaultModelOf(domain)).toBe('model-abc');
  });

  it('非字符串值回落空串', () => {
    const domain = makeDomainStub({
      'settings.execution': JSON.stringify({ defaultModel: 42 }),
    });
    expect(readExecutionDefaultModelOf(domain)).toBe('');
  });

  it('KV 损坏时回落空串', () => {
    const domain = makeDomainStub({
      'settings.execution': '{broken',
    });
    expect(readExecutionDefaultModelOf(domain)).toBe('');
  });
});
