/**
 * @jest-environment node
 */
// info Relay 标签快照筛选测试：只把停在空白页的 page 目标视为陈旧标签

import {
  describeStaleBlankRelayTabs,
  isBlankRelayTabUrl,
  isStaleBlankRelayTab,
  selectStaleBlankRelayTabs,
} from '../browserRelayTabs';

describe('browserRelayTabs', () => {
  it('识别空白地址', () => {
    expect(isBlankRelayTabUrl('')).toBe(true);
    expect(isBlankRelayTabUrl('about:blank')).toBe(true);
    expect(isBlankRelayTabUrl('about:blank#section')).toBe(true);
    expect(isBlankRelayTabUrl('https://example.com/')).toBe(false);
  });

  it('只统计 page 类型的空白标签', () => {
    expect(isStaleBlankRelayTab({ type: 'page', url: 'about:blank' })).toBe(true);
    expect(isStaleBlankRelayTab({ type: 'page', url: 'https://example.com/' })).toBe(false);
    expect(isStaleBlankRelayTab({ type: 'browser', url: 'about:blank' })).toBe(false);
    expect(isStaleBlankRelayTab(null)).toBe(false);
  });

  it('从 /json/list 响应中筛选陈旧空白标签', () => {
    const tabs = selectStaleBlankRelayTabs([
      { id: 'a', type: 'page', url: 'about:blank' },
      { id: 'b', type: 'page', url: 'https://example.com/' },
      { id: 'c', type: 'browser', url: 'about:blank' },
      { id: 'd', url: '' },
      null,
    ]);
    expect(tabs.map((tab) => tab.id)).toEqual(['a', 'd']);
    expect(describeStaleBlankRelayTabs(tabs)).toContain('2 stale blank tab(s)');
  });

  it('无陈旧标签时不产生日志文案', () => {
    expect(describeStaleBlankRelayTabs([])).toBeNull();
    expect(selectStaleBlankRelayTabs({ not: 'array' })).toEqual([]);
  });
});
