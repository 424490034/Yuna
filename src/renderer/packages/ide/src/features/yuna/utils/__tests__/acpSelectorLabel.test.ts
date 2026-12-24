// info acpSelectorLabel 测试：思考等级标签 / 组合标签 / 切换中判定 / 模型筛选

import {
  getCurrentThoughtLevelLabel,
  composeRuntimeSelectorLabel,
  isConfigSetting,
  filterModels,
} from '../../../../../../agent-chat/src/utils/acpSelectorLabel';

const thought = {
  id: 'thought_level',
  currentValue: 'high',
  options: [
    { value: 'low', label: 'Low' },
    { value: 'high', label: 'High' },
  ],
};

describe('getCurrentThoughtLevelLabel', () => {
  it('取当前值对应 label，缺省回退 currentValue，二者皆无返回空', () => {
    expect(getCurrentThoughtLevelLabel(thought)).toBe('High');
    expect(getCurrentThoughtLevelLabel({ id: 'x', currentValue: 'mid', options: [] })).toBe('mid');
    expect(getCurrentThoughtLevelLabel(null)).toBe('');
  });
});

describe('composeRuntimeSelectorLabel', () => {
  it('无思考等级仅返回模型名；有则以中间点连接', () => {
    expect(composeRuntimeSelectorLabel({ modelLabel: 'GPT-5' })).toBe('GPT-5');
    expect(composeRuntimeSelectorLabel({ modelLabel: 'GPT-5', thoughtLevel: thought })).toBe('GPT-5 \u00b7 High');
  });
});

describe('isConfigSetting', () => {
  it('setting 为 true', () => {
    expect(isConfigSetting({ state: 'setting' })).toBe(true);
    expect(isConfigSetting({ state: 'idle' })).toBe(false);
    expect(isConfigSetting(undefined)).toBe(false);
  });
});

describe('filterModels', () => {
  const models = [
    { id: 'gpt-5', label: 'GPT-5' },
    { id: 'claude', label: 'Claude' },
    { id: 'qwen3' },
  ];

  it('空关键字返回全部', () => {
    expect(filterModels(models, '  ')).toHaveLength(3);
  });

  it('大小写不敏感匹配 label/id', () => {
    expect(filterModels(models, 'gpt').map((m) => m.id)).toEqual(['gpt-5']);
    expect(filterModels(models, 'QWEN').map((m) => m.id)).toEqual(['qwen3']);
  });
});
