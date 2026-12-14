/**
 * @jest-environment node
 */
// info 配置链测试：默认值合并 / 非法值报错 / 表单元数据 / 变更比对。
import Schema from '@deepseek-ai/schemastery';
import { createVolatile } from '@deepseek-ai/cosmokit';
import {
  describePluginConfig,
  diffPluginConfig,
  resolvePluginConfig,
  sanitizePersistedConfig,
  unwrapVolatileConfig,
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

  it('volatile 字段解析后展开为普通值（跨 IPC 不再退化成空对象）', () => {
    const schema = Schema.object({
      sidebarPanel: Schema.boolean().default(false).volatile(),
      refreshInterval: Schema.number().default(5).volatile(),
      plain: Schema.string().default('x'),
    });
    const result = resolvePluginConfig(schema, { sidebarPanel: true });
    expect(result.errors).toEqual([]);
    // info JSON 序列化后仍是完整值：活引用（{ get() }）会被序列化成 {}
    expect(JSON.parse(JSON.stringify(result.config))).toEqual({
      sidebarPanel: true,
      refreshInterval: 5,
      plain: 'x',
    });
  });

  it('volatile 展开支持嵌套对象与数组', () => {
    const value = {
      regions: { cn: createVolatile({ enabled: true }) },
      list: [createVolatile(1), 2],
      plain: 'x',
    };
    expect(unwrapVolatileConfig(value)).toEqual({
      regions: { cn: { enabled: true } },
      list: [1, 2],
      plain: 'x',
    });
  });

  it('仅有 get 方法的普通对象不被当作活引用（Map 等不外泄）', () => {
    const map = new Map([['a', 1]]);
    const value = { holder: map, nested: { get: () => 'plain-object' } };
    const unwrapped = unwrapVolatileConfig(value) as {
      holder: Map<string, number>;
      nested: { get: () => string };
    };
    // info 非官方协议对象的 get 不调用，原样保留
    expect(unwrapped.holder).toBe(map);
    expect(unwrapped.nested.get()).toBe('plain-object');
  });

  it('Date / RegExp 等不透明对象原样保留（不被逐键拷成空对象）', () => {
    const when = new Date('2024-01-02T03:04:05.000Z');
    const pattern = /abc/gi;
    const unwrapped = unwrapVolatileConfig({ when, pattern }) as {
      when: Date;
      pattern: RegExp;
    };
    expect(unwrapped.when).toBe(when);
    expect(unwrapped.pattern).toBe(pattern);
  });

  it('持久化脏值按未设置剔除并回落默认值', () => {
    const schema = Schema.object({
      sidebarPanel: Schema.boolean().default(false).volatile(),
      edition: Schema.string().default('auto').volatile(),
      unknownKey: Schema.any(),
    });
    const result = resolvePluginConfig(
      schema,
      sanitizePersistedConfig(schema, { sidebarPanel: {}, edition: {}, unknownKey: 'keep' }),
    );
    expect(result.errors).toEqual([]);
    expect(result.config).toEqual({ sidebarPanel: false, edition: 'auto', unknownKey: 'keep' });
  });

  it('合法持久值不被剔除', () => {
    const schema = Schema.object({ sidebarPanel: Schema.boolean().default(false).volatile() });
    expect(sanitizePersistedConfig(schema, { sidebarPanel: true })).toEqual({ sidebarPanel: true });
  });
});
