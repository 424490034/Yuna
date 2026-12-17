/**
 * syncedConfigProjection 与 SyncedConfigPublisher 用例：
 * 投影剥离 secret/无损 JSON 校验，以及真实 Loader + schemastery 下的同步配置发布语义。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Context } from '@deepseek-ai/cordis';
import Loader from '@deepseek-ai/cordis-plugin-loader';
import type { Entry } from '@deepseek-ai/cordis-plugin-loader';
import z from '@deepseek-ai/schemastery';

import { hasSyncedFields, syncedValues } from '../syncedConfigProjection';
import { SyncedConfigPublisher } from '../syncedConfigPublisher';

/** 根上下文集合（afterEach 回收） */
const roots: Context[] = [];
/** 临时目录（afterEach 清理） */
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((ctx) => ctx.fiber.dispose().catch(() => undefined)));
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** 测试用 Config schema：覆盖 volatile / secret / 嵌套对象 / 数组 / 字典 / union / transform */
const Schema = z.object({
  cacheDir: z.string().default('.cache'),
  size: z.natural().default(1).volatile(),
  apiKey: z.string().role('secret').volatile(),
  office: z
    .object({ maxBytes: z.natural().default(8), token: z.string().role('secret') })
    .volatile(),
  tokens: z.array(z.string().role('secret')).default([]).volatile(),
  headers: z.dict(z.string().role('secret')).default({}).volatile(),
  choice: z
    .union([
      z.object({ kind: z.const('a'), secret: z.string().role('secret') }),
      z.string(),
    ])
    .default('plain')
    .volatile(),
  wrapped: z.transform(z.natural().default(2), (value) => value).volatile(),
});

/** 初始同步值基线 */
const initial = {
  size: 3,
  office: { maxBytes: 8 },
  tokens: [],
  headers: {},
  choice: 'plain',
};

describe('syncedValues 投影与 secret 剥离', () => {
  it('投影顶层 volatile 字段并移除所有 secret 位置', () => {
    const effective = Schema({
      size: 3,
      apiKey: 'k',
      office: { maxBytes: 9, token: 't' },
      tokens: ['x'],
      headers: { a: 'h' },
      choice: { kind: 'a', secret: 's' },
      wrapped: 2,
      extra: 1,
    });
    expect(syncedValues(Schema, effective, 'pkg')).toEqual({
      size: 3,
      office: { maxBytes: 9 },
      tokens: [],
      headers: {},
      choice: { kind: 'a' },
      wrapped: 2,
    });
    expect(syncedValues(z.object({ ordinary: z.string().default('x') }), {}, 'pkg')).toBeUndefined();
    expect(syncedValues(z.string(), 'x', 'pkg')).toBeUndefined();
  });

  it('读取 intersect 成员、容忍非对象值并拒绝有损 JSON', () => {
    const Joined = z.intersect([
      z.object({ a: z.natural().default(1).volatile() }),
      z.object({
        b: z.object({ c: z.string().role('secret') }).volatile(),
        d: z.dict(z.string()).volatile(),
        e: z.array(z.string()).volatile(),
      }),
    ]);
    expect(
      syncedValues(Joined, { a: 1, b: 'scalar', d: 'scalar', e: 'scalar' }, 'pkg'),
    ).toEqual({ a: 1, b: 'scalar', d: 'scalar', e: 'scalar' });
    expect(syncedValues(Joined, null, 'pkg')).toEqual({});
    expect(() => syncedValues(Joined, { a: Number.NaN }, 'pkg')).toThrow(
      'pkg Config field a is not lossless JSON',
    );
  });

  it('保留各 union 分支或 intersect 成员未声明的字段', () => {
    const a = z.object({ a: z.string() });
    const b = z.object({ b: z.string() });
    const schema = z.object({
      either: z.union([a, b]).volatile(),
      both: z.intersect([a, b]).volatile(),
      hidden: z
        .union([z.object({ kind: z.const('x'), token: z.string().role('secret') }), b])
        .volatile(),
    });
    expect(
      syncedValues(
        schema,
        { either: { a: 'one' }, both: { a: 'one', b: 'two' }, hidden: { kind: 'x', token: 't' } },
        'pkg',
      ),
    ).toEqual({ either: { a: 'one' }, both: { a: 'one', b: 'two' }, hidden: { kind: 'x' } });
  });

  it('hasSyncedFields 仅识别顶层 volatile', () => {
    expect(hasSyncedFields(Schema)).toBe(true);
    expect(hasSyncedFields(z.object({ plain: z.string() }))).toBe(false);
    expect(
      hasSyncedFields(
        z.object({ nested: z.object({ size: z.natural().default(1).volatile() }) }),
      ),
    ).toBe(false);
  });
});

/**
 * 提供一个可解析的浏览器包目录
 *
 * @param name 包名
 */
function writePackage(name: string): void {
  let dir = tempDirs[0];
  if (!dir) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-synced-config-'));
    tempDirs.push(dir);
  }
  const root = path.join(dir, 'node_modules', ...name.split('/'));
  fs.mkdirSync(path.join(root, 'lib'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      name,
      exports: { './client': './lib/client.js', './package.json': './package.json' },
      dsh: { client: { platform: 'web' } },
    }),
  );
  fs.writeFileSync(path.join(root, 'lib', 'client.js'), 'module.exports = {}\n');
}

/**
 * 构造真实 Loader 插件环境并创建发布器
 *
 * @param plugins 条目名 → 插件导出
 * @param configs 条目名 → 原始配置
 * @param disabled 禁用条目名
 * @returns 测试夹具
 */
async function harness(
  plugins: Record<string, object>,
  configs: Record<string, object> = {},
  disabled: string[] = [],
): Promise<{
  ctx: Context;
  entries: Record<string, Entry>;
  changed: jest.Mock;
  publisher: SyncedConfigPublisher;
  rows: Array<{ id: string; config?: unknown }>;
  sync: () => void;
  configOf: (id: string) => unknown;
}> {
  for (const name of Object.keys(plugins)) {
    writePackage(name);
  }
  const dir = tempDirs[0];
  const ctx = new Context();
  roots.push(ctx);
  (ctx as unknown as { baseUrl?: string }).baseUrl = `${pathToFileURL(dir as string).href}/`;
  await ctx.plugin(Loader);
  const loader = (ctx as unknown as { loader: { internal: unknown; create: (options: unknown) => Promise<string>; await: () => Promise<void>; resolve: (id: string) => Entry; entries: () => Iterable<Entry> } }).loader;
  loader.internal = {
    version: 'v2',
    import: async (name: string) => plugins[name],
  };
  const entries: Record<string, Entry> = {};
  for (const name of Object.keys(plugins)) {
    entries[name] = loader.resolve(
      await loader.create({
        name,
        disabled: disabled.includes(name),
        ...(configs[name] === undefined ? {} : { config: configs[name] }),
      }),
    );
  }
  await loader.await();
  /** 重发布回调替身 */
  const changed = jest.fn();
  const publisher = new SyncedConfigPublisher(ctx, loader.entries(), changed);
  /** 当前组合行 */
  let rows: Array<{ id: string; config?: unknown }> = Object.keys(plugins).map((id) => ({ id }));
  /** 对当前行重新应用 */
  const sync = (): void => {
    const records = new Map(
      loader.entries() && [...loader.entries()]
        .filter((entry) => (entry as unknown as { fiber?: unknown }).fiber !== undefined)
        .map((entry) => [entry.options.name, { loaderName: entry.options.name }] as const),
    );
    rows = publisher.apply(rows, records);
  };
  sync();
  /** 读取行同步值 */
  const configOf = (id: string): unknown => rows.find((row) => row.id === id)?.config;
  return { ctx, entries, changed, publisher, rows, sync, configOf };
}

describe('SyncedConfigPublisher 真实 Loader 发布语义', () => {
  it('volatile 更新只发布一次，等值跳过，无同步字段的行不含 config', async () => {
    const h = await harness(
      {
        '@fixture/pkg': { Config: Schema, apply: () => undefined },
        '@fixture/plain': { apply: () => undefined },
        '@fixture/off': { Config: Schema, apply: () => undefined },
      },
      { '@fixture/pkg': { size: 3, apiKey: 'k' }, '@fixture/plain': {} },
      ['@fixture/off'],
    );
    expect(h.configOf('@fixture/pkg')).toEqual(initial);
    expect(h.rows.find((row) => row.id === '@fixture/plain')).not.toHaveProperty('config');
    await h.entries['@fixture/pkg']!.update({ config: { size: 3, apiKey: 'changed' } });
    expect(h.changed).not.toHaveBeenCalled();
    expect(h.configOf('@fixture/pkg')).toEqual(initial);
    await h.entries['@fixture/pkg']!.update({ config: { size: 4, apiKey: 'changed' } });
    expect(h.changed).toHaveBeenCalledTimes(1);
    h.sync();
    expect(h.configOf('@fixture/pkg')).toEqual({ ...initial, size: 4 });
  });

  it('普通字段变化重挂插件后重发布，移除行后清理值', async () => {
    const h = await harness(
      { '@fixture/pkg': { Config: Schema, apply: () => undefined } },
      { '@fixture/pkg': { size: 3 } },
    );
    await h.entries['@fixture/pkg']!.update({ config: { size: 5, cacheDir: 'other' } });
    const loader = (h.ctx as unknown as { loader: { await: () => Promise<void> } }).loader;
    await loader.await();
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.sync();
    expect(h.configOf('@fixture/pkg')).toEqual({ ...initial, size: 5 });
    // info 移除条目：下次 apply 后该行值被清除
    const entriesMap = h.publisher as unknown as { values: Map<string, unknown> };
    expect(entriesMap.values.has('@fixture/pkg')).toBe(true);
    h.publisher.apply([], new Map());
    expect(entriesMap.values.has('@fixture/pkg')).toBe(false);
  });

  it('插件未激活时用自身 schema 解析原始配置并发布值', async () => {
    const h = await harness(
      { '@fixture/waiting': { inject: ['absent'], Config: Schema, apply: () => undefined } },
      { '@fixture/waiting': { size: 3 } },
    );
    const fiber = (h.ctx as unknown as {
      loader: { resolve: (id: string) => { fiber?: { ctx: { fiber: { effectiveConfig?: unknown } } } } };
    }).loader.resolve(h.entries['@fixture/waiting']!.id).fiber;
    expect(fiber?.ctx.fiber.effectiveConfig).toBeUndefined();
    // info 待激活条目的初始值：构造阶段 f 条目已有 fiber（pending）且被追踪
    const rows = h.publisher.apply([{ id: '@fixture/waiting' }], new Map([
      ['@fixture/waiting', { loaderName: '@fixture/waiting' }],
    ]));
    expect((rows[0] as { config?: unknown } | undefined)?.config).toEqual(initial);
  });

  it('配置表达式读取待注入服务时先不发布值，注入后发布', async () => {
    const Waiting = z.object({
      size: z.natural().default(1).volatile(),
      hosts: z.array(String).default([]),
    });
    const plugins: Record<string, object> = {
      '@fixture/pkg': { Config: Schema, apply: () => undefined },
    };
    const h = await harness(plugins, { '@fixture/pkg': { size: 3 } });
    writePackage('@fixture/waiting');
    plugins['@fixture/waiting'] = { inject: ['absent'], Config: Waiting, apply: () => undefined };
    const loader = (h.ctx as unknown as {
      loader: {
        internal: { import: (name: string) => Promise<unknown> };
        create: (options: unknown) => Promise<string>;
        await: () => Promise<void>;
       entries: () => Iterable<Entry>;
      };
    }).loader;
    loader.internal.import = async (name: string) => plugins[name];
    const createdId = await loader.create({
      name: '@fixture/waiting',
      config: { size: 3, hosts: { __jsExpr: 'ctx.absent.hosts' } },
    });
    await loader.await();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const records = new Map(
      [...loader.entries()]
        .filter((entry) => (entry as unknown as { fiber?: unknown }).fiber !== undefined)
        .map((entry) => [entry.options.name, { loaderName: entry.options.name }] as const),
    );
    const rows = h.publisher.apply(
      [{ id: '@fixture/pkg' }, { id: '@fixture/waiting' }],
      records,
    );
    expect(
      (rows.find((row) => row.id === '@fixture/waiting') as { config?: unknown } | undefined)?.config,
    ).toBeUndefined();
    // info 注入缺失服务后激活，状态事件触发重发布
    h.ctx.provide('absent' as never, { hosts: ['a'] } as never);
    await loader.await();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const nextRows = h.publisher.apply([{ id: '@fixture/pkg' }, { id: '@fixture/waiting' }], records);
    expect(
      (nextRows.find((row) => row.id === '@fixture/waiting') as { config?: unknown } | undefined)?.config,
    ).toEqual({ size: 3 });
    expect(createdId).toBeTruthy();
  });

  it('启动后新创建的待激活条目也发布值', async () => {
    const plugins: Record<string, object> = {
      '@fixture/pkg': { Config: Schema, apply: () => undefined },
    };
    const h = await harness(plugins, { '@fixture/pkg': { size: 3 } });
    writePackage('@fixture/late');
    plugins['@fixture/late'] = { inject: ['absent'], Config: Schema, apply: () => undefined };
    const loader = (h.ctx as unknown as {
      loader: {
        internal: { import: (name: string) => Promise<unknown> };
        create: (options: unknown) => Promise<string>;
        await: () => Promise<void>;
        entries: () => Iterable<Entry>;
      };
    }).loader;
    loader.internal.import = async (name: string) => plugins[name];
    await loader.create({ name: '@fixture/late', config: { size: 7 } });
    await loader.await();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const records = new Map(
      [...loader.entries()]
        .filter((entry) => (entry as unknown as { fiber?: unknown }).fiber !== undefined)
        .map((entry) => [entry.options.name, { loaderName: entry.options.name }] as const),
    );
    const rows = h.publisher.apply([{ id: '@fixture/pkg' }, { id: '@fixture/late' }], records);
    expect(
      (rows.find((row) => row.id === '@fixture/late') as { config?: unknown } | undefined)?.config,
    ).toEqual({ ...initial, size: 7 });
  });

  it('默认值：owner 采用配置值，非 owner 采用 schema 默认值', async () => {
    const h = await harness(
      { '@fixture/pkg': { Config: Schema, apply: () => undefined } },
      { '@fixture/pkg': { size: 3 } },
    );
    const rows = h.publisher.apply([{ id: '@fixture/pkg' }], new Map([
      ['@fixture/pkg', { loaderName: '@fixture/pkg' }],
    ]));
    expect(
      (h.publisher.graphEntriesFor(rows, undefined)[0] as { config?: unknown } | undefined)?.config,
    ).toEqual(initial);
    expect(
      (h.publisher.graphEntriesFor(rows, { kind: 'owner' })[0] as { config?: unknown } | undefined)?.config,
    ).toEqual(initial);
    const defaults = { ...initial, size: 1 };
    expect(
      (h.publisher.graphEntriesFor(rows, { kind: 'viewer' })[0] as { config?: unknown } | undefined)?.config,
    ).toEqual(defaults);
  });

  it('schema 拒绝空配置时非 owner 不提供默认值，owner 仍取配置值', async () => {
    const Required = z.object({ size: z.natural().required().volatile() });
    const h = await harness(
      { '@fixture/required': { Config: Required, apply: () => undefined } },
      { '@fixture/required': { size: 3 } },
    );
    const debugSpy = jest.spyOn(
      (h.ctx as unknown as { logger: { debug: () => void } }).logger,
      'debug',
    ).mockImplementation(() => undefined);
    await h.entries['@fixture/required']!.update({ config: { size: 4 } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const records = new Map([['@fixture/required', { loaderName: '@fixture/required' }]]);
    const rows = h.publisher.apply([{ id: '@fixture/required' }], records);
    expect(
      (h.publisher.graphEntriesFor(rows, { kind: 'owner' })[0] as { config?: unknown } | undefined)?.config,
    ).toEqual({ size: 4 });
    expect(
      (h.publisher.graphEntriesFor(rows, { kind: 'viewer' })[0] as { config?: unknown } | undefined)?.config,
    ).toBeUndefined();
    expect(debugSpy).toHaveBeenCalled();
  });

  it('有损 JSON 值保持上次发布值并记录错误', async () => {
    const h = await harness(
      { '@fixture/lossy': { Config: z.object({ n: z.any().volatile() }), apply: () => undefined } },
      { '@fixture/lossy': { n: 1 } },
    );
    const errorSpy = jest.spyOn(
      (h.ctx as unknown as { logger: { error: () => void } }).logger,
      'error',
    ).mockImplementation(() => undefined);
    expect(h.configOf('@fixture/lossy')).toEqual({ n: 1 });
    await h.entries['@fixture/lossy']!.update({ config: { n: Number.POSITIVE_INFINITY } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('@fixture/lossy Config field n') as string,
      }),
    );
    expect(h.configOf('@fixture/lossy')).toEqual({ n: 1 });
  });

  it('顺序：图重发布先于插件自身 loader/volatile-update 监听器', async () => {
    const order: string[] = [];
    const h = await harness(
      {
        '@fixture/ordered': {
          Config: Schema,
          apply: (ctx: Context) => {
            ctx.on('loader/volatile-update', () => {
              order.push('plugin');
            });
          },
        },
      },
      { '@fixture/ordered': { size: 1 } },
    );
    // info 释放默认发布器，避免与新发布器重复回调
    h.publisher.dispose();
    // info 重新构造发布器挂钩 changed 替身，确保 prepend 生效
    const publisher = new SyncedConfigPublisher(
      h.ctx,
      (h.ctx as unknown as { loader: { entries: () => Iterable<Entry> } }).loader.entries(),
      () => {
        order.push('graph');
      },
    );
    publisher.apply([{ id: '@fixture/ordered' }], new Map([
      ['@fixture/ordered', { loaderName: '@fixture/ordered' }],
    ]));
    await h.entries['@fixture/ordered']!.update({ config: { size: 2 } });
    expect(order).toEqual(['graph', 'plugin']);
  });

  it('同名条目的当前实例移除后回落同名存活实例', async () => {
    const h = await harness(
      {
        '@fixture/other': { apply: () => undefined },
        '@fixture/pkg': { Config: Schema, apply: () => undefined },
      },
      { '@fixture/pkg': { size: 1 } },
    );
    const loader = (h.ctx as unknown as {
      loader: {
        create: (options: unknown) => Promise<string>;
        resolve: (id: string) => Entry;
        await: () => Promise<void>;
        remove: (id: string) => void;
        entries: () => Iterable<Entry>;
      };
    }).loader;
    await loader.create({ name: '@fixture/pkg', disabled: true });
    const secondId = await loader.create({ name: '@fixture/pkg', config: { size: 2 } });
    await loader.await();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const records = new Map([['@fixture/pkg', { loaderName: '@fixture/pkg' }]]);
    let rows = h.publisher.apply([{ id: '@fixture/pkg' }], records);
    expect((rows[0] as { config?: unknown } | undefined)?.config).toEqual({ ...initial, size: 2 });
    loader.remove(secondId);
    await loader.await();
    await new Promise((resolve) => setTimeout(resolve, 0));
    rows = h.publisher.apply([{ id: '@fixture/pkg' }], records);
    expect((rows[0] as { config?: unknown } | undefined)?.config).toEqual({ ...initial, size: 1 });
  });

  it('dispose 清理 watch，后续 volatile 更新不再触发回调', async () => {
    const h = await harness(
      { '@fixture/pkg': { Config: Schema, apply: () => undefined } },
      { '@fixture/pkg': { size: 3 } },
    );
    h.publisher.dispose();
    await h.entries['@fixture/pkg']!.update({ config: { size: 9 } });
    expect(h.changed).not.toHaveBeenCalled();
  });
});
