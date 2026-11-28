// info 模型目录纯核心单测：roster 解析、归一 id、去重与本地/网关合并

import {
  dedupeCatalogItems,
  mergeCatalogs,
  normalizeCatalogItem,
  normalizeCatalogItems,
  parseRosterItems,
  readGatewayCatalogItems,
} from '../catalogCore';

describe('catalogCore 目录归一', () => {
  it('裸 id 组合为 provider/model，重复 id 只保留首次', () => {
    const items = normalizeCatalogItems([
      { id: 'gpt-x', provider: 'acct-1', name: 'GPT X' },
      { id: 'gpt-x', provider: 'acct-1', name: '重复项应丢弃' },
      { id: 'acct-2/claude-y', provider: 'acct-2', name: 'Claude Y' },
    ]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ id: 'acct-1/gpt-x', name: 'GPT X' });
    expect(items[1]).toMatchObject({ id: 'acct-2/claude-y', name: 'Claude Y' });
  });

  it('非法项与空 id 跳过，上下文窗口与能力字段透传', () => {
    const item = normalizeCatalogItem({
      id: 'gemini-z',
      provider: 'acct-3',
      contextWindow: 1000000,
      supportsReasoning: true,
      supportsImage: false,
    });
    expect(item).toMatchObject({
      id: 'acct-3/gemini-z',
      contextWindow: 1000000,
      supportsReasoning: true,
      supportsImage: false,
    });
    expect(normalizeCatalogItem(null)).toBeUndefined();
    expect(normalizeCatalogItem({ id: '   ' })).toBeUndefined();
    expect(normalizeCatalogItems(['bad', 42, { id: 'ok', provider: 'p' }])).toHaveLength(1);
  });
});

describe('catalogCore roster 消费', () => {
  it('解析 roster 数组并按归一 id 去重', () => {
    const items = parseRosterItems([
      { id: 'm-1', provider: 'p-1', name: '模型一', contextWindow: 128000 },
      { id: 'm-1', provider: 'p-1', name: '重复模型' },
      { id: 'm-2', provider: 'p-1', contextWindow: 200000 },
    ]);
    expect(items.map((item) => item.id)).toEqual(['p-1/m-1', 'p-1/m-2']);
    expect(items[0].name).toBe('模型一');
    expect(items[1].contextWindow).toBe(200000);
  });

  it('roster 非数组或缺失时返回空列表', () => {
    expect(parseRosterItems(undefined)).toEqual([]);
    expect(parseRosterItems({ models: [] })).toEqual([]);
  });

  it('对象响应同时消费 models 与 roster，跨来源重复只保留目录项', () => {
    const items = readGatewayCatalogItems({
      models: [{ id: 'm-1', provider: 'p-1', name: '目录项' }],
      roster: [
        { id: 'm-1', provider: 'p-1', name: 'roster 重复项' },
        { id: 'm-2', provider: 'p-1', contextWindow: 64000 },
      ],
    });
    expect(items.map((item) => item.id)).toEqual(['p-1/m-1', 'p-1/m-2']);
    expect(items[0].name).toBe('目录项');
  });

  it('数组响应按目录项处理，非对象非数组返回空列表', () => {
    expect(readGatewayCatalogItems([{ id: 'm-1', provider: 'p-1' }])).toHaveLength(1);
    expect(readGatewayCatalogItems('not-a-catalog')).toEqual([]);
  });

  it('对象响应无 roster 字段时仅消费 models（roster 缺失分支）', () => {
    const items = readGatewayCatalogItems({
      models: [{ id: 'm-1', provider: 'p-1', name: '目录项' }],
    });
    expect(items.map((item) => item.id)).toEqual(['p-1/m-1']);
  });
});

describe('catalogCore 合并与去重', () => {
  it('去重保留首次出现的条目', () => {
    expect(
      dedupeCatalogItems([
        { id: 'p-1/m-1', provider: 'p-1', name: 'first' },
        { id: 'p-1/m-1', provider: 'p-1', name: 'second' },
      ]),
    ).toEqual([{ id: 'p-1/m-1', provider: 'p-1', name: 'first' }]);
  });

  it('本地 provider 保留，网关补齐能力字段与额外模型', () => {
    const merged = mergeCatalogs(
      [{ id: 'acct-1/m-1', provider: 'acct-1', name: '本地名' }],
      [
        { id: 'acct-1/m-1', provider: 'acct-1', name: '网关名', contextWindow: 128000 },
        { id: 'acct-1/m-2', provider: 'acct-1', name: '仅网关' },
      ],
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({
      id: 'acct-1/m-1',
      provider: 'acct-1',
      name: '网关名',
      contextWindow: 128000,
    });
    expect(merged[1]).toMatchObject({ id: 'acct-1/m-2', name: '仅网关' });
  });

  it('目录构建不依赖凭据字段：含账户模型与静态模型即返回', () => {
    const local = normalizeCatalogItems([
      { id: 'glm-5.4', provider: 'acct-1', name: 'GLM-5.4', contextWindow: 1000000 },
      { id: 'glm-5.4', provider: 'acct-1', name: '重复' },
    ]);
    expect(local).toHaveLength(1);
    expect(local[0]).not.toHaveProperty('apiKey');
    expect(mergeCatalogs(local, []).map((item) => item.id)).toEqual(['acct-1/glm-5.4']);
  });
});
