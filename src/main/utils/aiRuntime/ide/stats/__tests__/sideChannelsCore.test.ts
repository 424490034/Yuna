/**
 * sideChannelsCore 测试：用途归类、明细后缀、会话轮次排除与判定模型识别
 */

import {
  DISCARDED_TURN_PURPOSE,
  SIDE_CHANNEL_CATEGORIES,
  isDecisionModelApi,
  sideChannelCategory,
} from '../sideChannelsCore';

describe('sideChannelsCore', () => {
  it('会话轮次用途不属于 side channel', () => {
    expect(sideChannelCategory(undefined)).toBeNull();
    expect(sideChannelCategory(null)).toBeNull();
    expect(sideChannelCategory('')).toBeNull();
    expect(sideChannelCategory('turn')).toBeNull();
    expect(sideChannelCategory('turn-error')).toBeNull();
    expect(sideChannelCategory('subagent')).toBeNull();
    expect(sideChannelCategory('team')).toBeNull();
    expect(sideChannelCategory('background')).toBeNull();
    expect(sideChannelCategory(DISCARDED_TURN_PURPOSE)).toBeNull();
  });

  it('标题与缓存预热按类别归并', () => {
    expect(sideChannelCategory('title')).toBe('title');
    expect(sideChannelCategory('title-drift')).toBe('title');
    expect(sideChannelCategory('cache-warm')).toBe('cache');
    expect(sideChannelCategory('judge_batch')).toBe('judge');
  });

  it('明细后缀归入基础用途类别', () => {
    expect(sideChannelCategory('cache-warm:extension-override')).toBe('cache');
    expect(sideChannelCategory('title:fork')).toBe('title');
  });

  it('未知用途自成一类（大小写与空白归一）', () => {
    expect(sideChannelCategory(' My-Extension ')).toBe('my-extension');
    expect(sideChannelCategory('auto-graph')).toBe('visualization');
  });

  it('类别表覆盖全部登记用途', () => {
    for (const category of Object.keys(SIDE_CHANNEL_CATEGORIES)) {
      for (const purpose of SIDE_CHANNEL_CATEGORIES[category]) {
        expect(sideChannelCategory(purpose)).toBe(category);
      }
    }
  });

  it('判定类模型按 api 识别', () => {
    expect(isDecisionModelApi('typesafe')).toBe(true);
    expect(isDecisionModelApi(' OpenAI-Decisions ')).toBe(true);
    expect(isDecisionModelApi('anthropic-messages')).toBe(false);
    expect(isDecisionModelApi(undefined)).toBe(false);
    expect(isDecisionModelApi(null)).toBe(false);
  });
});
