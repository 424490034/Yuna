// info 设置值守卫：归一化 / 自定义校验 / 类型判定 / 可读错误
import { acceptsSettingValue, prepareSettingValue, tryPrepareSettingValue } from './settingsValueGuardCore';
import type { SettingDefinition } from './settingsRegistryCore';

// info 构造数字设置定义（可选归一化/校验）
function numberDefinition(
  options: { normalize?: (value: unknown) => unknown; validate?: (value: unknown) => void } = {},
): SettingDefinition {
  return { id: 'agent.limit', type: 'number', default: 4, ...options };
}

describe('settingsValueGuardCore', () => {
  it('按类型判定值（enum 未声明允许值时按字符串放行）', () => {
    expect(acceptsSettingValue({ id: 'a', type: 'boolean', default: false }, true)).toBe(true);
    expect(acceptsSettingValue({ id: 'a', type: 'number', default: 0 }, Number.NaN)).toBe(false);
    expect(acceptsSettingValue({ id: 'a', type: 'string', default: '' }, 'x')).toBe(true);
    expect(acceptsSettingValue({ id: 'a', type: 'enum', default: 'x', enumValues: ['x'] }, 'y')).toBe(false);
    expect(acceptsSettingValue({ id: 'a', type: 'enum', default: 'x' }, 'y')).toBe(true);
    expect(acceptsSettingValue({ id: 'a', type: 'array', default: [] }, [])).toBe(true);
    expect(acceptsSettingValue({ id: 'a', type: 'record', default: {} }, [])).toBe(false);
  });

  it('归一化后返回钳制值', () => {
    const definition = numberDefinition({
      normalize: (value) => (typeof value === 'number' ? Math.max(1, Math.floor(value)) : value),
    });
    expect(prepareSettingValue(definition, 3.8)).toBe(3);
    expect(prepareSettingValue(definition, 0)).toBe(1);
  });

  it('自定义校验失败抛出带设置 id 的可读错误', () => {
    const definition = numberDefinition({
      validate: (value) => {
        if (value !== 10) throw new Error('only 10 is allowed');
      },
    });
    expect(() => prepareSettingValue(definition, 5)).toThrow(/agent\.limit/);
    expect(() => prepareSettingValue(definition, 5)).toThrow(/only 10 is allowed/);
  });

  it('归一化抛错转换为带设置 id 的错误', () => {
    const definition = numberDefinition({
      normalize: () => {
        throw new Error('bad normalize');
      },
    });
    expect(() => prepareSettingValue(definition, 1)).toThrow(/agent\.limit.*bad normalize/);
  });

  it('类型不匹配抛出期望类型错误', () => {
    expect(() => prepareSettingValue(numberDefinition(), 'x')).toThrow(/expected a number/);
    expect(() =>
      prepareSettingValue({ id: 'm.mode', type: 'enum', default: 'a', enumValues: ['a', 'b'] }, 'c'),
    ).toThrow(/expected one of a, b/);
  });

  it('安全准备失败返回错误而不抛出', () => {
    const result = tryPrepareSettingValue(numberDefinition(), 'x');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain('agent.limit');
    }
  });
});
