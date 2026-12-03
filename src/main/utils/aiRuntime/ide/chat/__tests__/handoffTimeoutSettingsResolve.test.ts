/**
 * @jest-environment node
 */
// info handoff 超时设置读取单测：正式根键 / agent 嵌套 / 旧扁平 / 0 与非法关闭

import {
  HANDOFF_TIMEOUT_SECONDS_SETTING_ID,
  resolveHandoffTimeoutMsFromSettings,
  resolveHandoffTimeoutSecondsSetting,
} from '../summarySettingsResolveCore';

describe('handoff 超时设置读取', () => {
  it('正式根键读取正秒数并换算毫秒', () => {
    expect(
      resolveHandoffTimeoutSecondsSetting({ compaction: { handoffTimeoutSeconds: 300 } }),
    ).toBe(300);
    expect(
      resolveHandoffTimeoutMsFromSettings({ compaction: { handoffTimeoutSeconds: 300 } }),
    ).toBe(300_000);
  });

  it('0 / 缺省 / 非法视为关闭', () => {
    expect(
      resolveHandoffTimeoutSecondsSetting({ compaction: { handoffTimeoutSeconds: 0 } }),
    ).toBeUndefined();
    expect(resolveHandoffTimeoutMsFromSettings({})).toBe(0);
    expect(
      resolveHandoffTimeoutMsFromSettings({ compaction: { handoffTimeoutSeconds: -5 } }),
    ).toBe(0);
  });

  it('兼容 agent.compaction 嵌套与旧扁平键', () => {
    expect(
      resolveHandoffTimeoutSecondsSetting({
        agent: { compaction: { handoffTimeoutSeconds: 60 } },
      }),
    ).toBe(60);
    expect(
      resolveHandoffTimeoutSecondsSetting({ agent: { handoffTimeoutSeconds: 30 } }),
    ).toBe(30);
  });

  it('设置 id 与目录注册项一致', () => {
    expect(HANDOFF_TIMEOUT_SECONDS_SETTING_ID).toBe('compaction.handoffTimeoutSeconds');
  });
});
