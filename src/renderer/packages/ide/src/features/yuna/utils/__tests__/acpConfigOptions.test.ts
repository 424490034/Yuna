// info acpConfigOptions 测试：findConfigOption / deriveSelectOption（category+回退 id、仅 select 型）

import { findConfigOption, deriveSelectOption, getOptionCurrentValue } from '../../../../../../agent-chat/src/utils/acpConfigOptions';
import type { AcpConfigOptionDto } from '../../../../../../agent-chat/src/utils/acpConfigOptions';

const options: AcpConfigOptionDto[] = [
  {
    id: 'mode',
    category: 'mode',
    type: 'select',
    current_value: 'default',
    options: [{ value: 'default', name: 'Default' }],
  },
  {
    id: 'reasoning_effort',
    category: 'thought_level',
    option_type: 'select',
    current_value: 'high',
    options: [
      { value: 'low', name: 'Low' },
      { value: 'high', label: 'High' },
    ],
  },
  { id: 'flag', category: 'other', type: 'boolean', options: [] },
];

describe('findConfigOption', () => {
  it('category 命中优先，回退 id 列表，找不到 null', () => {
    expect(findConfigOption(options, 'mode')?.id).toBe('mode');
    expect(findConfigOption(options, 'none', ['reasoning_effort'])?.id).toBe('reasoning_effort');
    expect(findConfigOption(options, 'none')).toBeNull();
    expect(findConfigOption(null, 'x')).toBeNull();
  });
});

describe('deriveSelectOption', () => {
  it('派生 select 型（name→label→value 展示名）', () => {
    const derived = deriveSelectOption(options, 'thought_level', ['thought_level', 'reasoning_effort']);
    expect(derived).toEqual({
      id: 'reasoning_effort',
      category: 'thought_level',
      currentValue: 'high',
      options: [
        { value: 'low', label: 'Low', description: undefined },
        { value: 'high', label: 'High', description: undefined },
      ],
    });
  });

  it('非 select 型返回 null', () => {
    expect(deriveSelectOption(options, 'other')).toBeNull();
  });

  it('getOptionCurrentValue 空安全', () => {
    expect(getOptionCurrentValue(undefined)).toBeNull();
    expect(getOptionCurrentValue(options[0])).toBe('default');
  });
});
