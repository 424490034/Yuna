// info config-catalog 测试：归一（select/boolean/string）+ 专用项排除 + 无效项过滤

import {
  normalizeConfigOptions,
  isDedicatedConfigOption,
  selectableConfigOptions,
  deriveModelsFromConfigOptions,
  deriveModesFromConfigOptions,
} from '../config-catalog';

describe('normalizeConfigOptions', () => {
  it('归一 select 型（name/label 兼容、options 过滤无效项）', () => {
    const out = normalizeConfigOptions([
      {
        id: 'thought',
        name: 'Thought Level',
        type: 'select',
        current_value: 'medium',
        options: [
          { value: 'low', label: 'Low' },
          { value: 'high', name: 'High', description: 'more' },
          { label: 'no-value' },
        ],
      },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].label).toBe('Thought Level');
    expect(out[0].currentValue).toBe('medium');
    expect(out[0].options).toEqual([
      { value: 'low', label: 'Low', description: undefined },
      { value: 'high', label: 'High', description: 'more' },
    ]);
  });

  it('归一 boolean/string 型', () => {
    const out = normalizeConfigOptions([
      { id: 'x', type: 'boolean', current_value: 'true' },
      { id: 'y', option_type: 'string' },
    ]);
    expect(out[0].type).toBe('boolean');
    expect(out[1].type).toBe('string');
  });

  it('默认类型为 select，缺 id 的项被过滤', () => {
    const out = normalizeConfigOptions([{ name: 'no-id' }, { id: 'keep' }]);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe('keep');
    expect(out[0].type).toBe('select');
  });

  it('非数组输入返回空', () => {
    expect(normalizeConfigOptions(null)).toEqual([]);
    expect(normalizeConfigOptions({})).toEqual([]);
  });
});

describe('selectableConfigOptions', () => {
  it('排除 model/mode 专用项（按 category 或 id）', () => {
    const options = normalizeConfigOptions([
      { id: 'model', category: 'model' },
      { id: 'mode', category: 'mode' },
      { id: 'thought', category: 'thought' },
    ]);
    expect(options.filter(isDedicatedConfigOption).map((o) => o.id)).toEqual(['model', 'mode']);
    expect(selectableConfigOptions(options).map((o) => o.id)).toEqual(['thought']);
  });
});

describe('分组候选项拍平', () => {
  it('分组 options 拍平为候选项', () => {
    const out = normalizeConfigOptions([
      {
        id: 'models',
        name: 'Model',
        category: 'model',
        type: 'select',
        current_value: 'gpt-5',
        options: [
          { name: 'OpenAI', options: [{ value: 'gpt-5', name: 'GPT-5' }] },
          { name: 'Anthropic', options: [{ value: 'claude-sonnet-4', name: 'Claude Sonnet 4' }] },
        ],
      },
    ]);
    expect(out[0]?.options.map((o) => o.value)).toEqual(['gpt-5', 'claude-sonnet-4']);
  });
});

describe('deriveModesFromConfigOptions', () => {
  it('按分类匹配 mode 并取当前值', () => {
    const options = normalizeConfigOptions([
      {
        id: 'session_mode',
        name: 'Mode',
        category: 'mode',
        type: 'select',
        currentValue: 'plan',
        options: [{ value: 'build', name: 'Build' }, { value: 'plan', name: 'Plan' }],
      },
    ]);
    const { modes, currentModeId } = deriveModesFromConfigOptions(options);
    expect(modes).toEqual([
      { id: 'build', name: 'Build', available: true },
      { id: 'plan', name: 'Plan', available: true },
    ]);
    expect(currentModeId).toBe('plan');
  });

  it('无匹配项返回空', () => {
    expect(deriveModesFromConfigOptions(normalizeConfigOptions([])).modes).toEqual([]);
  });
});

describe('deriveModelsFromConfigOptions', () => {
  it('按 id 别名匹配 models 并回退首项为当前值', () => {
    const options = normalizeConfigOptions([
      {
        id: 'models',
        name: 'Model',
        category: 'model',
        type: 'select',
        options: [{ value: 'gpt-5', name: 'GPT-5' }, { value: 'gpt-5-mini', name: 'GPT-5 mini' }],
      },
    ]);
    const { models, currentModelId } = deriveModelsFromConfigOptions(options);
    expect(models).toEqual([
      { modelId: 'gpt-5', name: 'GPT-5' },
      { modelId: 'gpt-5-mini', name: 'GPT-5 mini' },
    ]);
    expect(currentModelId).toBe('gpt-5');
  });
});
