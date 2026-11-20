/**
 * 七期设置渲染端模型测试：目录生成、默认值、钳制、校验与扁平值互转。
 */

import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  PHASE7_DOWNLOADS_BOUNDS,
} from '../../../../shared/ide/capabilityPhase7Settings';
import {
  PHASE7_SETTINGS_DEFAULT_VALUES,
  PHASE7_SETTINGS_FIELDS,
  PHASE7_SETTINGS_SECTIONS,
  buildPhase7SettingsFromForm,
  createPhase7SettingsFormValues,
  getPhase7SettingsField,
  isPhase7SettingsFormEqual,
  mergePhase7SettingsFormValues,
  validatePhase7FieldValue,
  validatePhase7SettingsForm,
} from '../phase7SettingsModel';
import type { Phase7SettingsFormValues } from '../phase7SettingsModel';

describe('七期设置模型目录', () => {
  it('生成八个分区与全部字段', () => {
    expect(PHASE7_SETTINGS_SECTIONS.map((section) => section.key)).toEqual([
      'eval',
      'webkit',
      'proTools',
      'downloads',
      'predict',
      'tiny',
      'spotlight',
      'ovnfs',
    ]);
    expect(PHASE7_SETTINGS_FIELDS).toHaveLength(21);
    expect(new Set(PHASE7_SETTINGS_FIELDS.map((field) => field.path)).size).toBe(21);
  });

  it('每个字段都携带标签、描述与默认值', () => {
    for (const field of PHASE7_SETTINGS_FIELDS) {
      expect(field.label.length).toBeGreaterThan(0);
      expect(field.description.length).toBeGreaterThan(0);
      expect(field.defaultValue).toBeDefined();
      expect(field.path).toBe(`${field.section}.${field.name}`);
    }
  });

  it('默认值与共享契约保持一致', () => {
    expect(PHASE7_SETTINGS_DEFAULT_VALUES['eval.enabled']).toBe(false);
    expect(PHASE7_SETTINGS_DEFAULT_VALUES['eval.language']).toBe('js');
    expect(PHASE7_SETTINGS_DEFAULT_VALUES['webkit.updatePolicy']).toBe('manual');
    expect(PHASE7_SETTINGS_DEFAULT_VALUES['downloads.concurrency']).toBe(3);
    expect(PHASE7_SETTINGS_DEFAULT_VALUES['tiny.cacheMaxBytes']).toBe(
      DEFAULT_PHASE7_CAPABILITY_SETTINGS.tiny.cacheMaxBytes,
    );
    expect(PHASE7_SETTINGS_DEFAULT_VALUES['ovnfs.backend']).toBe('worktree');
  });
});

describe('七期设置表单值互转', () => {
  it('缺省或损坏输入回落安全默认', () => {
    expect(createPhase7SettingsFormValues(undefined)).toEqual(
      PHASE7_SETTINGS_DEFAULT_VALUES,
    );
    expect(createPhase7SettingsFormValues('broken')).toEqual(
      PHASE7_SETTINGS_DEFAULT_VALUES,
    );
    expect(createPhase7SettingsFormValues({ capabilities: {} })).toEqual(
      PHASE7_SETTINGS_DEFAULT_VALUES,
    );
  });

  it('部分分区缺失时保留其余默认值', () => {
    const values = createPhase7SettingsFormValues({
      eval: { enabled: true, maxCells: 42 },
    });
    expect(values['eval.enabled']).toBe(true);
    expect(values['eval.maxCells']).toBe(42);
    expect(values['eval.language']).toBe('js');
    expect(values['webkit.installPolicy']).toBe('manual');
  });

  it('构建时按共享边界钳制数值', () => {
    const values: Phase7SettingsFormValues = {
      ...PHASE7_SETTINGS_DEFAULT_VALUES,
      'eval.maxCells': 9_999,
      'eval.memoryLimitBytes': 1,
      'downloads.concurrency': 0,
      'downloads.maxBytes': Number.MAX_SAFE_INTEGER,
      'tiny.cacheMaxBytes': 0,
    };
    const settings = buildPhase7SettingsFromForm(values);
    expect(settings.eval.maxCells).toBe(1_000);
    expect(settings.eval.memoryLimitBytes).toBe(1024 * 1024);
    expect(settings.downloads.concurrency).toBe(
      PHASE7_DOWNLOADS_BOUNDS.concurrency.min,
    );
    expect(settings.downloads.maxBytes).toBe(
      PHASE7_DOWNLOADS_BOUNDS.maxBytes.max,
    );
    expect(settings.tiny.cacheMaxBytes).toBe(1);
  });

  it('非数值回落字段默认值', () => {
    const values: Phase7SettingsFormValues = {
      ...PHASE7_SETTINGS_DEFAULT_VALUES,
      'eval.maxCells': 'broken',
    };
    expect(buildPhase7SettingsFromForm(values).eval.maxCells).toBe(
      DEFAULT_PHASE7_CAPABILITY_SETTINGS.eval.maxCells,
    );
  });
});

describe('七期设置校验', () => {
  const concurrencyField = getPhase7SettingsField('downloads.concurrency');

  it('数值字段校验边界与类型', () => {
    expect(concurrencyField).toBeDefined();
    if (!concurrencyField) {
      return;
    }
    expect(validatePhase7FieldValue(concurrencyField, 3)).toBeNull();
    expect(validatePhase7FieldValue(concurrencyField, 0)).toBe('不能小于 1');
    expect(validatePhase7FieldValue(concurrencyField, 17)).toBe('不能大于 16');
    expect(validatePhase7FieldValue(concurrencyField, 'x')).toBe(
      '请输入有效数字',
    );
    expect(validatePhase7FieldValue(concurrencyField, 3.5)).toBe('请输入整数');
  });

  it('枚举与布尔字段拒绝非法取值', () => {
    const backendField = getPhase7SettingsField('ovnfs.backend');
    const enabledField = getPhase7SettingsField('eval.enabled');
    if (!backendField || !enabledField) {
      throw new Error('model fields missing');
    }
    expect(validatePhase7FieldValue(backendField, 'ovnfs')).toBeNull();
    expect(validatePhase7FieldValue(backendField, 'remote')).toBe(
      '取值不在允许范围',
    );
    expect(validatePhase7FieldValue(enabledField, false)).toBeNull();
    expect(validatePhase7FieldValue(enabledField, 'yes')).toBe(
      '请选择开关状态',
    );
  });

  it('整表校验按扁平路径返回错误', () => {
    expect(validatePhase7SettingsForm(PHASE7_SETTINGS_DEFAULT_VALUES)).toEqual(
      {},
    );
    const errors = validatePhase7SettingsForm({
      ...PHASE7_SETTINGS_DEFAULT_VALUES,
      'downloads.concurrency': 0,
    });
    expect(errors).toEqual({ 'downloads.concurrency': '不能小于 1' });
  });
});

describe('七期设置表单工具', () => {
  it('比较与合并扁平值', () => {
    const defaults = { ...PHASE7_SETTINGS_DEFAULT_VALUES };
    const merged = mergePhase7SettingsFormValues(defaults, {
      'eval.enabled': true,
    });
    expect(merged['eval.enabled']).toBe(true);
    expect(isPhase7SettingsFormEqual(defaults, defaults)).toBe(true);
    expect(isPhase7SettingsFormEqual(defaults, merged)).toBe(false);
  });
});
