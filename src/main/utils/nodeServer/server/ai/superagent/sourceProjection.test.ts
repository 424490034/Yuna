// info 来源投影单测：健康判定、事实提取、字段生成、计数缺省

import {
  sourceDtoOf,
  sourceFactsOf,
  sourceFieldsOf,
  sourceHealthOf,
  type SourceChannelShape,
} from './sourceProjection';

/** 组装一条渠道记录 */
function channelOf(overrides: Partial<SourceChannelShape> = {}): SourceChannelShape {
  return { id: 'ch-1', type: 'feishu', name: '研发群机器人', isActive: true, ...overrides };
}

describe('sourceHealthOf', () => {
  it('启用且无错误时 ready', () => {
    expect(sourceHealthOf(channelOf())).toEqual({ state: 'ready' });
  });

  it('启用但有连接错误时 error 并带详情', () => {
    expect(sourceHealthOf(channelOf({ lastError: ' websocket closed ' }))).toEqual({
      state: 'error',
      detail: 'websocket closed',
    });
  });

  it('未启用时按 starting', () => {
    expect(sourceHealthOf(channelOf({ isActive: false }))).toEqual({ state: 'starting' });
  });

  it('未启用即使有错误也不报 error（还没在跑）', () => {
    expect(sourceHealthOf(channelOf({ isActive: false, lastError: 'boom' }))).toEqual({
      state: 'starting',
    });
  });
});

describe('sourceFactsOf', () => {
  it('只提取实际存在的字段', () => {
    expect(sourceFactsOf(channelOf())).toEqual([]);
  });

  it('账号、连接状态、最近检查都齐全时全部列出', () => {
    const facts = sourceFactsOf(
      channelOf({ accountId: 'acc-9', status: 'connected', lastCheckedAt: 1_700_000_000_000 }),
    );
    expect(facts.map((fact) => fact.label)).toEqual(['账号', '连接状态', '最近检查']);
    expect(facts[0].value).toBe('acc-9');
    expect(facts[2].value).toBe(new Date(1_700_000_000_000).toISOString());
  });

  it('非法时间戳不生成事实', () => {
    expect(sourceFactsOf(channelOf({ lastCheckedAt: Number.NaN }))).toEqual([]);
  });
});

describe('sourceFieldsOf', () => {
  it('始终给出启用开关', () => {
    expect(sourceFieldsOf(channelOf({ isActive: false, name: undefined }))).toEqual([
      { key: 'enabled', type: 'switch', value: false },
    ]);
  });

  it('有展示名时附带名称字段', () => {
    expect(sourceFieldsOf(channelOf())).toEqual([
      { key: 'enabled', type: 'switch', value: true },
      { key: 'name', type: 'text', value: '研发群机器人' },
    ]);
  });
});

describe('sourceDtoOf', () => {
  it('投影标题、种类与启用状态', () => {
    const dto = sourceDtoOf(channelOf({ id: 'ch-7', type: 'qq' }));
    expect(dto).toEqual({
      id: 'ch-7',
      kind: 'qq',
      title: '研发群机器人',
      enabled: true,
      health: { state: 'ready' },
      facts: [],
      fields: [
        { key: 'enabled', type: 'switch', value: true },
        { key: 'name', type: 'text', value: '研发群机器人' },
      ],
    });
  });

  it('没有名字时标题回落到 id', () => {
    expect(sourceDtoOf(channelOf({ id: 'ch-8', name: undefined })).title).toBe('ch-8');
  });

  it('默认不带 24 小时计数', () => {
    expect(sourceDtoOf(channelOf()).counts).toBeUndefined();
  });
});
