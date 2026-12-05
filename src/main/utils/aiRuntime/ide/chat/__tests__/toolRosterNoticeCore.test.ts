/**
 * toolRosterNoticeCore 单测：差分计算、提示渲染与接线契约。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildToolRosterNotice, computeToolRosterDelta } from '../toolRosterNoticeCore';

describe('computeToolRosterDelta', () => {
  it('新增与移除分别计算并升序', () => {
    const d = computeToolRosterDelta(['b', 'a'], ['a', 'c', 'b', 'd']);
    expect(d.added).toEqual(['c', 'd']);
    expect(d.removed).toEqual([]);
    const d2 = computeToolRosterDelta(['a', 'b', 'c'], ['b']);
    expect(d2.removed).toEqual(['a', 'c']);
  });

  it('上一轮缺失视为空集', () => {
    expect(computeToolRosterDelta(undefined, ['x'])).toEqual({ added: ['x'], removed: [] });
  });

  it('去空与去重', () => {
    expect(computeToolRosterDelta([' a ', '', 'a'], ['a', ' '])).toEqual({ added: [], removed: [] });
  });
});

describe('buildToolRosterNotice', () => {
  it('无变化返回空串', () => {
    expect(buildToolRosterNotice({ added: [], removed: [] })).toBe('');
  });

  it('新增与移除都渲染并带 system-notice 包裹', () => {
    const text = buildToolRosterNotice({ added: ['c'], removed: ['a'] });
    expect(text).toContain('<system-notice>');
    expect(text).toContain('Now available: c.');
    expect(text).toContain('No longer available: a.');
    expect(text).toContain('Your current tool schema is authoritative');
    expect(text).toContain('</system-notice>');
  });
});

describe('toolRosterNotice 接线契约', () => {
  it('ideChatService 维护每线程快照并在轮次上下文注入差分提示', () => {
    const source = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');
    expect(source).toContain('toolRosterSnapshotByThread');
    expect(source).toContain('computeToolRosterDelta(previousToolRoster, turnToolNames)');
    expect(source).toContain('prep.turnContextBlocks.push(toolRosterNotice)');
  });
});

