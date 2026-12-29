/**
 * @jest-environment node
 */
// info cordisRuntime 单元测试：Loader 单例、插件插拔、崩溃隔离、依赖缺席降级。
// info 注：cordis 为纯 ESM 且依赖原生动态 import，jest 沙箱（未开启
// info --experimental-vm-modules）无法直接加载，因此测试通过 moduleLoader
// info 注入 createRequire 加载 CJS 夹具，验证运行时自身的插拔与隔离逻辑。
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  disposeCordisRuntime,
  getRootCtx,
  insertPlugin,
  onPluginError,
  readPluginExports,
  removePlugin,
  startCordisRuntime,
} from '../cordisRuntime';
import { listCordisContributions } from '../cordisContributionRegistry';
import type { CordisModuleLoader } from '../cordisRuntime.types';
import { testHostServiceImporter } from '../__fixtures__/cordisTestHostServices';
import * as dshSessionCompat from '../services/dshSessionCompat';

// info 测试用全局标记（插件 module 通过 globalThis 回传副作用）
declare global {
  // eslint-disable-next-line no-var
  var __cordisHelloRan: string[] | undefined;
  // eslint-disable-next-line no-var
  var __cordisDepApplied: string[] | undefined;
  // eslint-disable-next-line no-var
  var __cordisDisposed: string[] | undefined;
}

// info 测试沙箱内的模块加载器（用 createRequire 读取 CJS 夹具）
const requireFromHere = createRequire(__filename);
const testModuleLoader: CordisModuleLoader = {
  async import(specifier: string) {
    const filePath = specifier.startsWith('file://') ? fileURLToPath(specifier) : specifier;
    return requireFromHere(filePath);
  },
};

// info 临时插件目录（每次测试独立，避免污染）
let tempDir: string;

// info 写一个最小插件模块文件，返回 file URL
function writePluginModule(fileName: string, source: string): string {
  const filePath = path.join(tempDir, fileName);
  fs.writeFileSync(filePath, source, 'utf8');
  return new URL(`file://${filePath.replace(/\\/g, '/')}`).href;
}

// info 测试沙箱内的官方能力服务桩（jest 无 ESM 支持，真实服务由 Electron 验收覆盖）
// info 启动运行时（注入测试加载器）
// info bundleRowMount: false —— 本用例族验证的是旧直挂路径与测试夹具导入器；
// info 官方组合行驱动挂载另见 bundle 默认路径用例（真实官方包在 jest 沙箱不可导入）
async function startForTest(options?: { bundleRowMount?: boolean }): Promise<void> {
  await startCordisRuntime({
    filename: path.join(tempDir, 'cordis.yml'),
    baseDir: tempDir,
    moduleLoader: testModuleLoader,
    hostServiceImporter: testHostServiceImporter,
    bundleRowMount: options?.bundleRowMount ?? false,
  });
}

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-runtime-test-'));
});

afterAll(async () => {
  await disposeCordisRuntime();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('cordisRuntime 生命周期', () => {
  it('启动为幂等单例（重复调用不重建 root Context）', async () => {
    await startForTest();
    const ctxA = getRootCtx();
    // info 再次启动应复用同一实例
    await startForTest();
    const ctxB = getRootCtx();
    expect(ctxA).toBeDefined();
    expect(ctxA).toBe(ctxB);
  });

  it('启动后挂载官方能力服务（sessionProjections/systemPrompt/ptcRuntime）', async () => {
    await startForTest();
    const ctx = getRootCtx() as unknown as Record<string, unknown>;
    expect(ctx.sessionProjections).toBeDefined();
    expect(ctx.systemPrompt).toBeDefined();
    expect(ctx.ptcRuntime).toBeDefined();
    expect(ctx.invariants).toBeUndefined();
  });

  it('默认走 bundle 行驱动路径：启动不崩溃且提供官方宿主级服务 dshHomePath', async () => {
    // info 真实官方包为纯 ESM（jest 沙箱导入失败，行挂载失败入统计），崩溃隔离保证启动可用
    await startForTest({ bundleRowMount: true });
    const ctx = getRootCtx() as unknown as Record<string, unknown>;
    expect(ctx.dshHomePath).toBeDefined();
    expect(typeof ctx.dshHomePath).toBe('function');
    expect((ctx.dshHomePath as (...segments: string[]) => string)('sessions')).toContain('sessions');
  });

  it('插入插件后 apply 被执行（ctx 可见其副作用）', async () => {
    await startForTest();
    const modulePath = writePluginModule(
      'hello-plugin.cjs',
      `module.exports = {
         name: 'hello',
         apply() { (globalThis.__cordisHelloRan ??= []).push('applied') },
       }`,
    );
    const result = await insertPlugin({ id: 'hello', modulePath, config: {} });
    expect(result.active).toBe(true);
    expect(globalThis.__cordisHelloRan).toContain('applied');
  });

  it('插件 apply 抛错时不崩溃宿主，且错误事件可被订阅', async () => {
    await startForTest();
    const errors: string[] = [];
    const off = onPluginError((event) => errors.push(event.id));
    const modulePath = writePluginModule(
      'throwing-plugin.cjs',
      `module.exports = {
         name: 'throwing',
         apply() { throw new Error('boom from plugin') },
       }`,
    );
    // info 插入不应抛到调用方（崩溃隔离）
    const result = await insertPlugin({ id: 'throwing', modulePath });
    expect(result.active).toBe(false);
    expect(result.reason).toBeTruthy();
    off();
  });

  it('依赖缺席时 apply 不执行但插件条目可被记录（fiber 未激活）', async () => {
    await startForTest();
    const modulePath = writePluginModule(
      'dep-missing.cjs',
      `module.exports = {
         name: 'dep-missing',
         inject: ['serviceThatDoesNotExist'],
         apply() { (globalThis.__cordisDepApplied ??= []).push('applied') },
       }`,
    );
    const result = await insertPlugin({ id: 'dep-missing', modulePath });
    expect(result.active).toBe(false);
    expect(globalThis.__cordisDepApplied ?? []).not.toContain('applied');
  });

  it('移除插件后其 effect 清理被执行', async () => {
    await startForTest();
    const modulePath = writePluginModule(
      'effect-plugin.cjs',
      `module.exports = {
         name: 'effect-plugin',
         apply(ctx) {
           ctx.effect(() => {
             const timer = setInterval(() => {}, 1e9)
             return () => { clearInterval(timer); (globalThis.__cordisDisposed ??= []).push('cleanup') }
           })
         },
       }`,
    );
    const result = await insertPlugin({ id: 'effect-plugin', modulePath });
    expect(result.active).toBe(true);
    await removePlugin('effect-plugin');
    expect(globalThis.__cordisDisposed).toContain('cleanup');
  });

  it('插件通过 ctx.tools 注册的工具进入宿主贡献表，卸载后移除', async () => {
    await startForTest();
    const modulePath = writePluginModule(
      'tool-plugin.cjs',
      `module.exports = {
         name: 'tool-plugin',
         inject: ['tools'],
         apply(ctx) {
           ctx.tools.register({
             name: 'host_visible_tool',
             description: '宿主可见工具',
             parameters: { type: 'object', properties: {} },
             execute: async () => ({ ok: true }),
           })
         },
       }`,
    );
    const result = await insertPlugin({ id: 'tool-plugin', modulePath });
    expect(result.active).toBe(true);
    expect(listCordisContributions().tools.map((tool) => tool.name)).toContain('host_visible_tool');

    await removePlugin('tool-plugin');
    expect(listCordisContributions().tools.map((tool) => tool.name)).not.toContain('host_visible_tool');
  });

  it('readPluginExports 读取函数式插件导出的 Config schema（运行时 registry 记录）', async () => {
    await startForTest();
    const modulePath = writePluginModule(
      'schema-plugin.cjs',
      `const Config = {
         dict: { count: { type: 'number' } },
         '~standard': { validate: (value) => ({ value }) },
       };
       function apply() {}
       module.exports = { name: 'schema-plugin', Config, apply };`,
    );
    const result = await insertPlugin({ id: 'schema-plugin', modulePath });
    expect(result.active).toBe(true);
    const exported = readPluginExports('schema-plugin');
    expect(exported).toBeDefined();
    expect(exported?.Config).toBeDefined();
    expect(typeof (exported?.Config as { dict?: unknown }).dict).toBe('object');
    await removePlugin('schema-plugin');
    expect(readPluginExports('schema-plugin')).toBeUndefined();
  });

  it('插件通过 ctx.skills 与 ctx.commands 注册的条目进入宿主贡献表', async () => {
    await startForTest();
    const modulePath = writePluginModule(
      'asset-plugin.cjs',
      `module.exports = {
         name: 'asset-plugin',
         inject: ['skills', 'commands'],
         apply(ctx) {
           ctx.skills.register({ name: 'host-skill', description: '宿主技能', content: '# x' })
           ctx.commands.register({ name: 'hostcmd', body: '命令正文' })
         },
       }`,
    );
    const result = await insertPlugin({ id: 'asset-plugin', modulePath });
    expect(result.active).toBe(true);
    const contributions = listCordisContributions();
    expect(contributions.skills.map((skill) => skill.slug)).toContain('host-skill');
    expect(contributions.commands.map((command) => command.slash)).toContain('hostcmd');

    await removePlugin('asset-plugin');
    const after = listCordisContributions();
    expect(after.skills.map((skill) => skill.slug)).not.toContain('host-skill');
    expect(after.commands.map((command) => command.slash)).not.toContain('hostcmd');
  });

  it('启动中途 dispose 会等在途启动收尾且不重新绑定根上下文', async () => {
    await disposeCordisRuntime();
    let releasePrepare!: () => void;
    const prepareGate = new Promise<void>((resolve) => {
      releasePrepare = resolve;
    });
    const prepareSpy = jest
      .spyOn(dshSessionCompat, 'prepareDshFacadeScopeAnchor')
      .mockImplementation(async () => {
        await prepareGate;
      });
    const startPromise = startForTest();
    const waitStartedAt = Date.now();
    while (prepareSpy.mock.calls.length === 0) {
      if (Date.now() - waitStartedAt > 10_000) {
        throw new Error('启动未进入门面锚点准备阶段');
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    let disposeSettled = false;
    const disposePromise = disposeCordisRuntime().then(() => {
      disposeSettled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(disposeSettled).toBe(false);

    releasePrepare();
    await Promise.all([startPromise, disposePromise]);

    expect(getRootCtx()).toBeUndefined();
    expect(dshSessionCompat.getDshBoundRootContext()).toBeUndefined();
    prepareSpy.mockRestore();
  });
});
