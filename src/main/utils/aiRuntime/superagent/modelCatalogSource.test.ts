// info Super-agent 模型目录源单测：models 域 entries 映射、enabledIds 过滤与损坏兜底

jest.mock('../../nodeServer/server/ideAsync/settingsRpc', () => ({
  readIdeSettingsFromDisk: jest.fn(),
}));

import { readIdeSettingsFromDisk } from '../../nodeServer/server/ideAsync/settingsRpc';
import { readIdeModelCatalogItems } from './modelCatalogSource';

/** 取 jest 桩并设定本次返回值 */
function mockSettings(value: unknown, throws = false): void {
  const stub = readIdeSettingsFromDisk as jest.MockedFunction<typeof readIdeSettingsFromDisk>;
  if (throws) {
    stub.mockImplementation(() => {
      throw new Error('settings not ready');
    });
  } else {
    stub.mockReturnValue(value as Record<string, unknown>);
  }
}

describe('readIdeModelCatalogItems', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('settings 缺失时返回空目录', () => {
    mockSettings(undefined);
    expect(readIdeModelCatalogItems()).toEqual([]);
  });

  it('读取失败时返回空目录', () => {
    mockSettings(undefined, true);
    expect(readIdeModelCatalogItems()).toEqual([]);
  });

  it('entries 映射为目录条目（label 回落链 displayName → requestName → id）', () => {
    mockSettings({
      models: {
        entries: [
          { id: 'm1', displayName: '模型一', requestName: 'req-1', contextWindowTokens: 128000 },
          { id: 'm2', displayName: '', requestName: 'req-2' },
          { id: 'm3' },
        ],
      },
    });
    expect(readIdeModelCatalogItems()).toEqual([
      { id: 'm1', label: '模型一', contextWindow: 128000 },
      { id: 'm2', label: 'req-2', contextWindow: 0 },
      { id: 'm3', label: 'm3', contextWindow: 0 },
    ]);
  });

  it('enabledIds 存在时过滤未启用条目', () => {
    mockSettings({
      models: {
        entries: [{ id: 'm1' }, { id: 'm2' }],
        enabledIds: ['m2'],
      },
    });
    expect(readIdeModelCatalogItems().map((item) => item.id)).toEqual(['m2']);
  });

  it('enabledIds 缺省时不过滤', () => {
    mockSettings({
      models: {
        entries: [{ id: 'm1' }, { id: 'm2' }],
      },
    });
    expect(readIdeModelCatalogItems().map((item) => item.id)).toEqual(['m1', 'm2']);
  });

  it('非法条目与空 id 被跳过', () => {
    mockSettings({
      models: {
        entries: [null, 'bad', { id: '   ' }, { id: 'm1' }],
      },
    });
    expect(readIdeModelCatalogItems().map((item) => item.id)).toEqual(['m1']);
  });

  it('models 域损坏（非数组 entries）时返回空目录', () => {
    mockSettings({ models: { entries: 'broken' } });
    expect(readIdeModelCatalogItems()).toEqual([]);
  });
});
