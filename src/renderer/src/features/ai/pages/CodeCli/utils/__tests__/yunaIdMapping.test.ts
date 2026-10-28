// info yuna 平台桥 id 映射测试：前缀识别 + 账户 id 反解 + requestName 剥离
import type { UserModelEntry } from '../../../../../../../packages/ide/src/features/yuna/panelEntry';
import {
  isYunaPlatformEntryId,
  isYunaPlatformProviderId,
  parseYunaEntryId,
  resolveYunaEntry,
  toCliProviderId,
} from '../yunaIdMapping';

// info 构造 yuna 模型条目
function makeEntry(overrides: Partial<UserModelEntry> = {}): UserModelEntry {
  return {
    id: 'ocm-acct-1-gpt-4o',
    providerId: 'ocp-acct-1',
    displayName: 'GPT-4o',
    requestName: 'gpt-4o',
    ...overrides,
  };
}

describe('yunaIdMapping 前缀识别', () => {
  it('识别并剥离 ocp- 供应商前缀', () => {
    expect(isYunaPlatformProviderId('ocp-acct-1')).toBe(true);
    expect(toCliProviderId('ocp-acct-1')).toBe('acct-1');
    expect(isYunaPlatformProviderId('local-provider')).toBe(false);
    expect(toCliProviderId('local-provider')).toBeNull();
  });

  it('识别 ocm- 模型条目前缀', () => {
    expect(isYunaPlatformEntryId('ocm-acct-1-gpt-4o')).toBe(true);
    expect(isYunaPlatformEntryId('model-local')).toBe(false);
  });
});

describe('parseYunaEntryId 账户反解', () => {
  it('反解为原账户 id 与裸 requestName', () => {
    expect(parseYunaEntryId('ocm-acct-1-gpt-4o', ['acct-1'])).toEqual({
      providerId: 'acct-1',
      requestName: 'gpt-4o',
      modelId: 'acct-1/gpt-4o',
    });
  });

  it('账户 id 含连字符时按最长匹配避免误切', () => {
    expect(parseYunaEntryId('ocm-acct-1-gpt-4o', ['acct', 'acct-1'])).toEqual({
      providerId: 'acct-1',
      requestName: 'gpt-4o',
      modelId: 'acct-1/gpt-4o',
    });
  });

  it('未知账户或非平台条目返回 null', () => {
    expect(parseYunaEntryId('ocm-unknown-gpt-4o', ['acct-1'])).toBeNull();
    expect(parseYunaEntryId('model-local', ['acct-1'])).toBeNull();
  });
});

describe('resolveYunaEntry 条目解析', () => {
  it('优先使用 providerId 并剥离 requestName 前缀', () => {
    const entry = makeEntry({ requestName: 'acct-1/gpt-4o' });
    expect(resolveYunaEntry(entry, ['acct-1'])).toEqual({
      providerId: 'acct-1',
      requestName: 'gpt-4o',
      modelId: 'acct-1/gpt-4o',
    });
  });

  it('providerId 不可用时回退 id 反解', () => {
    const entry = makeEntry({ providerId: '', id: 'ocm-acct-1-gpt-4o' });
    expect(resolveYunaEntry(entry, ['acct-1'])?.providerId).toBe('acct-1');
  });
});
