/**
 * @jest-environment node
 */
/**
 * pluginClientModuleRegistry 用例：Loader 增量 dirty 刷新、reconcile 幂等、
 * 条目增删更新、错误隔离与 rebuilt 版本通知。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Context } from '@deepseek-ai/cordis';

import {
  PluginClientModuleRegistry,
  startPluginClientModuleRegistry,
  stopPluginClientModuleRegistry,
} from '../pluginClientModuleRegistry';
import { computePluginArtifactRev } from '../../pluginClientManifestCore';

/** 模拟 Loader 条目 */
interface FakeEntry {
  /** 条目选项 */
  options: { id: string; name: string };
  /** 条目 fiber 占位 */
  fiber?: unknown;
  /** 禁用标记 */
  disabled?: boolean;
}

/** 构造带 on 捕获与 Loader 条目集合的伪 Context */
function makeFakeCtx(entries: FakeEntry[]): {
  ctx: Context;
  emitPlugin: (fiber: { entry?: { options: { name: string } } }) => void;
  setEntries: (next: FakeEntry[]) => void;
} {
  let listeners: Array<(fiber: unknown) => void> = [];
  let currentEntries = entries;
  const ctx = {
    on: jest.fn((_name: string, listener: (fiber: unknown) => void) => {
      listeners.push(listener);
      return () => {
        listeners = listeners.filter((item) => item !== listener);
      };
    }),
    loader: {
      entries: () => currentEntries,
    },
  } as unknown as Context;
  return {
    ctx,
    emitPlugin: (fiber) => {
      for (const listener of listeners) {
        listener(fiber);
      }
    },
    setEntries: (next) => {
      currentEntries = next;
    },
  };
}

/** 写入一个声明 dsh.client(web) 的包目录 */
function writeClientPackage(root: string, pkgName: string, entry = 'lib/client.js', dirName?: string): string {
  const dir = path.join(root, dirName ?? pkgName.replace(/\//g, '_'));
  fs.mkdirSync(path.join(dir, path.dirname(entry)), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: pkgName,
      dsh: { client: { platform: 'web', entry, inject: ['@deepseek-ai/dsh-client-ui-slots'] } },
    }),
    'utf8',
  );
  fs.writeFileSync(path.join(dir, entry), 'export const row = () => 1;\n', 'utf8');
  return dir;
}

/** 写入仅通过 exports["./client"] 声明客户端入口的官方形态包目录 */
function writeExportsClientPackage(root: string, pkgName: string): { dir: string; entryFile: string } {
  const dir = path.join(root, pkgName.replace(/\//g, '_'));
  const entryFile = path.join(dir, 'lib', 'client.browser.js');
  fs.mkdirSync(path.dirname(entryFile), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: pkgName,
      main: 'lib/index.js',
      exports: { './client': { default: './lib/client.browser.js' } },
      dsh: { client: { platform: 'web', isolation: 'script' } },
    }),
    'utf8',
  );
  fs.writeFileSync(entryFile, 'export const row = () => 2;\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'lib', 'index.js'), 'export const host = () => true;\n', 'utf8');
  return { dir, entryFile };
}

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 创建并登记临时目录 */
function createTempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-client-module-registry-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  stopPluginClientModuleRegistry();
  jest.restoreAllMocks();
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

describe('PluginClientModuleRegistry', () => {
  it('flushAll 扫描 Loader 条目并按 dsh.client 声明登记记录', () => {
    const root = createTempRoot();
    const pkgDir = writeClientPackage(root, '@demo/row-a');
    const { ctx } = makeFakeCtx([
      { options: { id: 'row-a', name: pkgDir }, fiber: {} },
      // info 无 fiber 条目（未激活）应被跳过
      { options: { id: 'idle-row', name: pkgDir }, fiber: undefined },
      // info 非客户端行（无 dsh.client）不产生记录
      { options: { id: 'host-row', name: '@demo/not-exist-pkg' }, fiber: {} },
    ]);
    const registry = new PluginClientModuleRegistry(ctx);
    const errors = registry.flushAll();
    expect(errors).toEqual([]);
    const records = registry.list();
    expect(records).toHaveLength(1);
    expect(records[0]?.packageName).toBe('@demo/row-a');
    expect(records[0]?.loaderId).toBe('row-a');
    expect(records[0]?.entry.entry).toBe('lib/client.js');
    expect(records[0]?.meta.declaration.inject).toEqual(['@deepseek-ai/dsh-client-ui-slots']);
    expect(records[0]?.entry.rev).toBe(computePluginArtifactRev(path.join(pkgDir, 'lib/client.js')));
    expect(registry.findByLoaderId('row-a')?.packageName).toBe('@demo/row-a');
    expect(registry.findByLoaderName(pkgDir)?.packageName).toBe('@demo/row-a');
  });

  it('未变化条目 reconcile 不触发图变化且不重复读 package.json（重复 dirty 合并）', () => {
    const root = createTempRoot();
    const pkgDir = writeClientPackage(root, '@demo/row-b');
    const { ctx } = makeFakeCtx([{ options: { id: 'row-b', name: pkgDir }, fiber: {} }]);
    const onChanged = jest.fn();
    const registry = new PluginClientModuleRegistry(ctx, { onChanged });
    registry.flushAll();
    expect(onChanged).toHaveBeenCalledTimes(1);

    const readSpy = jest.spyOn(fs, 'readFileSync');
    const manifestReads = (): number =>
      readSpy.mock.calls.filter(([file]) => String(file).endsWith('package.json')).length;
    const before = manifestReads();

    // info 同一条目名重复标脏：微任务刷新只处理一轮
    registry.markDirty(pkgDir);
    registry.markDirty(pkgDir);
    registry.markDirty(pkgDir);
    return Promise.resolve()
      .then(() => new Promise((resolve) => setTimeout(resolve, 0)))
      .then(() => {
        expect(manifestReads() - before).toBe(1);
        expect(onChanged).toHaveBeenCalledTimes(1);
      });
  });

  it('条目新增/移除触发记录增删；disabled 条目不登记', async () => {
    const root = createTempRoot();
    const pkgA = writeClientPackage(root, '@demo/row-c');
    const pkgB = writeClientPackage(root, '@demo/row-d');
    const { ctx, setEntries, emitPlugin } = makeFakeCtx([
      { options: { id: 'row-c', name: pkgA }, fiber: {} },
    ]);
    const registry = new PluginClientModuleRegistry(ctx);
    registry.flushAll();
    expect(registry.list().map((record) => record.packageName)).toEqual(['@demo/row-c']);

    // info 追加新条目并通过 internal/plugin 事件触发微任务刷新
    setEntries([
      { options: { id: 'row-c', name: pkgA }, fiber: {} },
      { options: { id: 'row-d', name: pkgB }, fiber: {} },
      { options: { id: 'row-disabled', name: pkgB }, fiber: {}, disabled: true },
    ]);
    emitPlugin({ entry: { options: { name: pkgB } } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(registry.list().map((record) => record.packageName).sort()).toEqual([
      '@demo/row-c',
      '@demo/row-d',
    ]);

    // info 移除 row-c 条目后记录被删除
    setEntries([{ options: { id: 'row-d', name: pkgB }, fiber: {} }]);
    emitPlugin({ entry: { options: { name: pkgA } } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(registry.list().map((record) => record.packageName)).toEqual(['@demo/row-d']);
    expect(registry.findByLoaderId('row-c')).toBeUndefined();
  });

  it('rebuilt 版本未变返回原值不通知；入口变化后翻新并通知监听者', () => {
    const root = createTempRoot();
    const pkgDir = writeClientPackage(root, '@demo/row-e');
    const { ctx } = makeFakeCtx([{ options: { id: 'row-e', name: pkgDir }, fiber: {} }]);
    const registry = new PluginClientModuleRegistry(ctx);
    registry.flushAll();
    const first = registry.findByLoaderId('row-e');
    expect(first).toBeDefined();
    const onRebuilt = jest.fn();
    const onGraph = jest.fn();
    registry.onRebuilt(onRebuilt);
    registry.onGraphChanged(onGraph);

    // info 文件未变：版本一致直接返回
    expect(registry.rebuilt('@demo/row-e')).toBe(first?.entry.rev);
    expect(onRebuilt).not.toHaveBeenCalled();
    expect(onGraph).not.toHaveBeenCalled();

    // info 入口内容变化：rev 翻新并通知
    const entryFile = path.join(pkgDir, 'lib', 'client.js');
    fs.writeFileSync(entryFile, 'export const row = () => 123456;\n', 'utf8');
    const nextRev = registry.rebuilt('@demo/row-e');
    expect(nextRev).toBe(computePluginArtifactRev(entryFile));
    expect(nextRev).not.toBe(first?.entry.rev);
    expect(onRebuilt).toHaveBeenCalledWith('@demo/row-e', nextRev);
    expect(onGraph).toHaveBeenCalledTimes(1);
    expect(registry.rebuilt('@demo/unknown')).toBeUndefined();
  });

  it('同包多活跃来源 reconcile 报错且不阻断其他包；entries() 异常保留已发布表', async () => {
    const root = createTempRoot();
    const pkgDir = writeClientPackage(root, '@demo/row-f');
    const dupA = writeClientPackage(root, '@demo/row-dup', 'lib/client.js', 'dup-a');
    const dupB = writeClientPackage(root, '@demo/row-dup', 'lib/client.js', 'dup-b');
    // info 两个目录都声明同名包 @demo/row-dup
    const { ctx } = makeFakeCtx([
      { options: { id: 'row-f', name: pkgDir }, fiber: {} },
      { options: { id: 'dup-a', name: dupA }, fiber: {} },
      { options: { id: 'dup-b', name: dupB }, fiber: {} },
    ]);
    const errors: Error[] = [];
    const registry = new PluginClientModuleRegistry(ctx, {
      onError: (error) => errors.push(error),
      onChanged: () => undefined,
    });
    const initialErrors = registry.flushAll();
    expect(initialErrors.some((error) => error.message.includes('multiple active Loader sources'))).toBe(true);
    // info flushAll 走独立错误收集通道，而微任务 flush 走 onError 回调
    registry.markDirty(dupA);
    registry.markDirty(dupB);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errors.length).toBeGreaterThan(0);
    // info 单包失败不阻断其他包登记；冲突包保留最后一次成功发布记录（官方 last-good 语义）
    expect(registry.findByLoaderId('row-f')?.packageName).toBe('@demo/row-f');
    expect(registry.findByLoaderId('dup-a')?.packageName).toBe('@demo/row-dup');
    expect(registry.findByLoaderId('dup-b')).toBeUndefined();

    // info entries() 抛错时消费本轮 dirty、保留已发布表并上报错误
    const brokenCtx = {
      on: jest.fn(),
      loader: {
        entries: () => {
          throw new Error('loader entries unavailable');
        },
      },
    } as unknown as Context;
    const brokenErrors: Error[] = [];
    const brokenRegistry = new PluginClientModuleRegistry(brokenCtx, {
      onError: (error) => brokenErrors.push(error),
    });
    brokenRegistry.markDirty('some-entry');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(brokenErrors.map((error) => error.message)).toContain('loader entries unavailable');
    expect(brokenRegistry.list()).toEqual([]);
  });

  it('同包目录多活跃来源（主入口 file URL 与 bundle 子行）按目录去重只登记一条且不报错', () => {
    const root = createTempRoot();
    const { dir, entryFile } = writeExportsClientPackage(root, '@demo/row-shared');
    const entryUrl = new URL(`file://${path.resolve(dir, 'lib', 'index.js').replace(/\\/g, '/')}`).href;
    const subRowPath = path.join(dir, 'lib', 'index.js');
    const { ctx } = makeFakeCtx([
      { options: { id: 'shared-main', name: entryUrl }, fiber: {} },
      { options: { id: 'shared-sub', name: subRowPath }, fiber: {} },
    ]);
    const errors: Error[] = [];
    const registry = new PluginClientModuleRegistry(ctx, {
      onError: (error) => errors.push(error),
    });
    expect(registry.flushAll()).toEqual([]);
    registry.markDirty(entryUrl);
    registry.markDirty(subRowPath);
    const records = registry.list();
    expect(records).toHaveLength(1);
    expect(records[0]?.packageName).toBe('@demo/row-shared');
    // info exports["./client"].default 解析到官方真实入口，而非硬编码 lib/client.js
    expect(records[0]?.entry.entry).toBe('lib/client.browser.js');
    expect(records[0]?.entry.rev).toBe(computePluginArtifactRev(entryFile));
    return new Promise((resolve) => setTimeout(resolve, 0)).then(() => {
      expect(errors).toEqual([]);
    });
  });

  it('startPluginClientModuleRegistry 共享单例：同一进程重复启动复用实例并可停止', () => {
    const root = createTempRoot();
    const pkgDir = writeClientPackage(root, '@demo/row-g');
    const { ctx } = makeFakeCtx([{ options: { id: 'row-g', name: pkgDir }, fiber: {} }]);
    const first = startPluginClientModuleRegistry(ctx);
    const second = startPluginClientModuleRegistry(ctx);
    expect(second).toBe(first);
    expect(first.findByLoaderId('row-g')?.packageName).toBe('@demo/row-g');
    stopPluginClientModuleRegistry();
    const third = startPluginClientModuleRegistry(ctx);
    expect(third).not.toBe(first);
    stopPluginClientModuleRegistry();
  });

  it('仅 plugin/client.js 存在时按文件探测登记入口（不回落缺失的 lib/client.js）', () => {
    const root = createTempRoot();
    const dir = path.join(root, 'plugin-only-pkg');
    fs.mkdirSync(path.join(dir, 'plugin'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: '@demo/plugin-only', dsh: { client: { platform: 'web' } } }),
      'utf8',
    );
    const entryFile = path.join(dir, 'plugin', 'client.js');
    fs.writeFileSync(entryFile, 'export const row = () => 3;\n', 'utf8');
    const { ctx } = makeFakeCtx([{ options: { id: 'row-plugin-only', name: dir }, fiber: {} }]);
    const registry = new PluginClientModuleRegistry(ctx);
    const errors = registry.flushAll();
    expect(errors).toEqual([]);
    const record = registry.findByLoaderId('row-plugin-only');
    expect(record?.entry.entry).toBe('plugin/client.js');
    expect(record?.meta.clientPath).toBe(entryFile);
  });
});
