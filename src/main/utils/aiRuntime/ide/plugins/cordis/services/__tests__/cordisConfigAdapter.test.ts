/**
 * @jest-environment node
 */
// info 配置链测试：默认值合并 / 非法值报错 / 表单元数据 / 变更比对。
import Schema from '@deepseek-ai/schemastery';
import { createVolatile } from '@deepseek-ai/cosmokit';
import {
  describePluginConfig,
  diffPluginConfig,
  mergeConfigLayers,
  redactSecrets,
  resolvePluginConfig,
  restoreRedactedSecrets,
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

  it('字段元数据标记 secret 与 volatile，且 secret 不泄漏默认值', () => {
    const schema = Schema.object({
      apiKey: Schema.string().role('secret').default('leak-me'),
      mode: Schema.string().default('fast').volatile(),
      plain: Schema.string().default('x'),
    });
    const fields = describePluginConfig(schema);
    const apiKey = fields.find((field) => field.key === 'apiKey');
    expect(apiKey).toMatchObject({ secret: true, required: false });
    expect(apiKey?.defaultValue).toBeUndefined();
    expect(JSON.stringify(apiKey)).not.toContain('leak-me');
    expect(fields.find((field) => field.key === 'mode')).toMatchObject({ volatile: true });
    expect(fields.find((field) => field.key === 'plain')?.volatile).toBeUndefined();
  });

  it('redactSecrets 递归剥离 object/dict/array 内的 secret 且不修改输入', () => {
    const schema = Schema.object({
      apiKey: Schema.string().role('secret').default('default-key'),
      nested: Schema.object({ token: Schema.string().role('secret'), keep: Schema.string() }),
      headers: Schema.dict(Schema.string().role('secret')),
      tokens: Schema.array(Schema.string().role('secret')),
    });
    const input = {
      apiKey: 'secret-1',
      nested: { token: 'secret-2', keep: 'visible' },
      headers: { a: 'h1', b: 'h2' },
      tokens: ['t1', 't2'],
    };
    const snapshot = JSON.stringify(input);
    const redacted = redactSecrets(schema, input);
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(redacted.value).toEqual({
      nested: { keep: 'visible' },
      headers: {},
      tokens: [],
    });
    expect(JSON.stringify(redacted.value)).not.toContain('secret-');
    expect(JSON.stringify(redacted.value)).not.toContain('h1');
    expect(JSON.stringify(redacted.value)).not.toContain('t1');
    // info 位置清单标记每个 secret 是否设置过值
    const byPath = new Map(redacted.secrets.map((s) => [JSON.stringify(s.path), s.set]));
    expect(byPath.get(JSON.stringify(['apiKey']))).toBe(true);
    expect(byPath.get(JSON.stringify(['nested', 'token']))).toBe(true);
    expect(byPath.get(JSON.stringify(['headers', 'a']))).toBe(true);
    expect(byPath.get(JSON.stringify(['tokens', '0']))).toBe(true);
  });

  it('redactSecrets 未设置的 secret 也列入位置清单且 set 为 false', () => {
    const schema = Schema.object({
      apiKey: Schema.string().role('secret'),
      name: Schema.string(),
    });
    const redacted = redactSecrets(schema, { name: 'demo' });
    expect(redacted.value).toEqual({ name: 'demo' });
    expect(redacted.secrets).toEqual([{ path: ['apiKey'], set: false }]);
  });

  it('restoreRedactedSecrets 补回未重述的既有 secret，重述的新值优先', () => {
    const schema = Schema.object({
      apiKey: Schema.string().role('secret'),
      nested: Schema.object({ token: Schema.string().role('secret') }),
      plain: Schema.string(),
    });
    const previous = { apiKey: 'old-key', nested: { token: 'old-token' }, plain: 'a' };
    // info 表单脱敏后用空值/缺省重提交：旧 secret 全部补回
    expect(restoreRedactedSecrets(schema, previous, { plain: 'b' })).toEqual({
      apiKey: 'old-key',
      nested: { token: 'old-token' },
      plain: 'b',
    });
    // info 用户重述新 secret：新值覆盖，未重述的继续补回
    expect(restoreRedactedSecrets(schema, previous, { apiKey: 'new-key', plain: 'b' })).toEqual({
      apiKey: 'new-key',
      nested: { token: 'old-token' },
      plain: 'b',
    });
    // info 此前未设置的 secret 不补回
    expect(restoreRedactedSecrets(schema, { plain: 'a' }, { plain: 'b' })).toEqual({ plain: 'b' });
  });

  it('mergeConfigLayers 递归合并普通对象，其余值整体覆盖', () => {
    expect(
      mergeConfigLayers(
        { a: 1, nested: { x: 1, y: 2 }, list: [1] },
        { nested: { y: 3, z: 4 }, list: [2] },
      ),
    ).toEqual({ a: 1, nested: { x: 1, y: 3, z: 4 }, list: [2] });
    expect(mergeConfigLayers({ a: 1 }, null)).toBeNull();
  });
});
