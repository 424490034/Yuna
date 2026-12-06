/**
 * @jest-environment node
 */
// info 配置链测试：默认值合并 / 非法值报错 / 表单元数据 / 变更比对。
import Schema from '@deepseek-ai/schemastery';
import {
  describePluginConfig,
  diffPluginConfig,
  resolvePluginConfig,
} from '../cordisConfigAdapter';

describe('cordisConfigAdapter', () => {
  it('无 schema 时按空配置透传且无错误', () => {
    const result = resolvePluginConfig(undefined, { a: 1 });
    expect(result).toEqual({ config: { a: 1 }, errors: [] });
  });

  it('校验通过时合并默认值', () => {
    const schema = Schema.object({
      allowParallelInProgress: Schema.boolean().default(false),
      label: Schema.string().default('todo'),
    });
    const result = resolvePluginConfig(schema, {});
    expect(result.errors).toEqual([]);
    expect(result.config).toEqual({ allowParallelInProgress: false, label: 'todo' });
  });

  it('必填字段缺失时报错', () => {
    const schema = Schema.object({
      allowParallelInProgress: Schema.boolean().required(),
    });
    const result = resolvePluginConfig(schema, {});
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('类型错误时报错并保留原始配置', () => {
    const schema = Schema.object({ count: Schema.number() });
    const result = resolvePluginConfig(schema, { count: 'not-a-number' });
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.config).toEqual({ count: 'not-a-number' });
  });

  it('表单字段元数据含类型/默认值/必填/描述', () => {
    const schema = Schema.object({
      enabled: Schema.boolean().default(true).description('是否启用'),
      count: Schema.number().min(1).max(10),
      mode: Schema.union([Schema.const('a'), Schema.const('b')]),
    });
    const fields = describePluginConfig(schema);
    const enabled = fields.find((field) => field.key === 'enabled');
    expect(enabled).toMatchObject({
      type: 'boolean',
      defaultValue: true,
      description: '是否启用',
      required: false,
    });
    const count = fields.find((field) => field.key === 'count');
    expect(count).toMatchObject({ type: 'number', min: 1, max: 10, required: true });
    const mode = fields.find((field) => field.key === 'mode');
    expect(mode).toMatchObject({ type: 'enum', enumValues: ['a', 'b'] });
  });

  it('hidden 字段不进入表单', () => {
    const schema = Schema.object({
      secret: Schema.string().hidden(),
      visible: Schema.string(),
    });
    const fields = describePluginConfig(schema);
    expect(fields.map((field) => field.key)).toEqual(['visible']);
  });

  it('配置比对识别变化字段', () => {
    const same = diffPluginConfig({ a: 1, b: 'x' }, { a: 1, b: 'x' });
    expect(same.changed).toBe(false);
    const changed = diffPluginConfig({ a: 1, b: 'x' }, { a: 2, b: 'x', c: true });
    expect(changed.changed).toBe(true);
    expect(changed.changedKeys).toEqual(['a', 'c']);
  });
});
