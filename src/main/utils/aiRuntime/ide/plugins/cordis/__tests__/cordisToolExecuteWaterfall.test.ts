/**
 * @jest-environment node
 */
/**
 * cordisToolExecuteWaterfall 单元测试：无监听直通 / 透传 / 短路回放 /
 * 取消优先 / 监听器缺陷回退。
 *
 * 注：cordis 为纯 ESM 包，jest 沙箱通过 moduleLoader 注入 CJS 夹具加载插件。
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { disposeCordisRuntime, insertPlugin, removePlugin, startCordisRuntime } from '../cordisRuntime';
import { runCordisToolExecuteAround } from '../cordisToolExecuteWaterfall';
import type { CordisModuleLoader } from '../cordisRuntime.types';
import { testHostServiceImporter } from '../__fixtures__/cordisTestHostServices';

// info 测试沙箱模块加载器（createRequire 读取 CJS 夹具）
const requireFromHere = createRequire(__filename);
const testModuleLoader: CordisModuleLoader = {
  async import(specifier: string) {
    const filePath = specifier.startsWith('file://') ? fileURLToPath(specifier) : specifier;
    return requireFromHere(filePath);
  },
};

// info 临时插件目录
let tempDir: string;

/**
 * 写插件模块文件并返回 file URL
 *
 * @param fileName 文件名
 * @param source 模块源码
 * @returns file URL
 */
function writePluginModule(fileName: string, source: string): string {
  const filePath = path.join(tempDir, fileName);
  fs.writeFileSync(filePath, source, 'utf8');
  return new URL(`file://${filePath.replace(/\\/g, '/')}`).href;
}

/**
 * 构造执行身份
 *
 * @param signal 取消信号
 * @returns 执行身份
 */
function buildExec(signal: AbortSignal): {
  callId: string;
  name: string;
  arguments: Record<string, unknown>;
  signal: AbortSignal;
} {
  return { callId: 'call-1', name: 'demo_tool', arguments: { q: 'hi' }, signal };
}

/**
 * 加载监听器插件
 *
 * @param id 插件 id
 * @param listenerSource 监听器函数源码
 */
async function loadListenerPlugin(id: string, listenerSource: string): Promise<void> {
  const modulePath = writePluginModule(
    `${id}.cjs`,
    `module.exports = {
       name: '${id}',
       apply(ctx) { ctx.on('tools/execute', ${listenerSource}) },
     }`,
  );
  const result = await insertPlugin({ id, modulePath });
  expect(result.active).toBe(true);
}

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-tool-execute-'));
});

afterEach(async () => {
  await disposeCordisRuntime();
  // info dispose 后清理临时插件目录残留文件
  for (const file of fs.readdirSync(tempDir)) {
    fs.rmSync(path.join(tempDir, file), { force: true });
  }
});

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('runCordisToolExecuteAround', () => {
  it('运行时未启动时直通工具本体', async () => {
    let bodyRuns = 0;
    const result = await runCordisToolExecuteAround({
      exec: buildExec(new AbortController().signal),
      body: async () => {
        bodyRuns += 1;
        return 'direct';
      },
    });
    expect(result).toEqual({ ok: true, value: 'direct', replayed: false });
    expect(bodyRuns).toBe(1);
  });

  it('无 tools/execute 监听器时直通工具本体', async () => {
    await startCordisRuntime({
      filename: path.join(tempDir, 'cordis.yml'),
      baseDir: tempDir,
      moduleLoader: testModuleLoader,
      hostServiceImporter: testHostServiceImporter,
    });
    let bodyRuns = 0;
    const result = await runCordisToolExecuteAround({
      exec: buildExec(new AbortController().signal),
      body: async () => {
        bodyRuns += 1;
        return 'direct';
      },
    });
    expect(result).toEqual({ ok: true, value: 'direct', replayed: false });
    expect(bodyRuns).toBe(1);
  });

  it('监听器调用 next() 时透传工具本体结果', async () => {
    await startCordisRuntime({
      filename: path.join(tempDir, 'cordis.yml'),
      baseDir: tempDir,
      moduleLoader: testModuleLoader,
      hostServiceImporter: testHostServiceImporter,
    });
    await loadListenerPlugin(
      'pass-through',
      `async (exec, next) => {
         const outcome = await next();
         return outcome;
       }`,
    );
    let bodyRuns = 0;
    const result = await runCordisToolExecuteAround({
      exec: buildExec(new AbortController().signal),
      body: async () => {
        bodyRuns += 1;
        return { echoed: true };
      },
    });
    expect(result).toEqual({ ok: true, value: { echoed: true }, replayed: false });
    expect(bodyRuns).toBe(1);
  });

  it('监听器不调用 next() 时短路回放且不执行工具本体', async () => {
    await startCordisRuntime({
      filename: path.join(tempDir, 'cordis.yml'),
      baseDir: tempDir,
      moduleLoader: testModuleLoader,
      hostServiceImporter: testHostServiceImporter,
    });
    await loadListenerPlugin(
      'short-circuit',
      `async () => ({ isError: false, value: { cached: true } })`,
    );
    let bodyRuns = 0;
    const result = await runCordisToolExecuteAround({
      exec: buildExec(new AbortController().signal),
      body: async () => {
        bodyRuns += 1;
        return { cached: false };
      },
    });
    expect(result).toEqual({ ok: true, value: { cached: true }, replayed: true });
    expect(bodyRuns).toBe(0);
  });

  it('取消已生效时不回放短路结果，交还工具本体', async () => {
    await startCordisRuntime({
      filename: path.join(tempDir, 'cordis.yml'),
      baseDir: tempDir,
      moduleLoader: testModuleLoader,
      hostServiceImporter: testHostServiceImporter,
    });
    await loadListenerPlugin(
      'short-circuit',
      `async () => ({ isError: false, value: { cached: true } })`,
    );
    const controller = new AbortController();
    controller.abort();
    let bodyRuns = 0;
    const result = await runCordisToolExecuteAround({
      exec: buildExec(controller.signal),
      body: async () => {
        bodyRuns += 1;
        return { fresh: true };
      },
    });
    expect(result).toEqual({ ok: true, value: { fresh: true }, replayed: false });
    expect(bodyRuns).toBe(1);
  });

  it('监听器抛错时记录并回退工具本体', async () => {
    await startCordisRuntime({
      filename: path.join(tempDir, 'cordis.yml'),
      baseDir: tempDir,
      moduleLoader: testModuleLoader,
      hostServiceImporter: testHostServiceImporter,
    });
    await loadListenerPlugin(
      'throwing',
      `async () => { throw new Error('listener boom') }`,
    );
    let bodyRuns = 0;
    const result = await runCordisToolExecuteAround({
      exec: buildExec(new AbortController().signal),
      body: async () => {
        bodyRuns += 1;
        return 'fallback';
      },
    });
    expect(result).toEqual({ ok: true, value: 'fallback', replayed: false });
    expect(bodyRuns).toBe(1);
  });

  it('工具本体抛错时按失败结果返回', async () => {
    await startCordisRuntime({
      filename: path.join(tempDir, 'cordis.yml'),
      baseDir: tempDir,
      moduleLoader: testModuleLoader,
      hostServiceImporter: testHostServiceImporter,
    });
    await loadListenerPlugin(
      'pass-through',
      `async (exec, next) => {
         return await next();
       }`,
    );
    const result = await runCordisToolExecuteAround({
      exec: buildExec(new AbortController().signal),
      body: async () => {
        throw new Error('body boom');
      },
    });
    expect(result).toEqual({ ok: false, error: 'body boom', replayed: false });
  });

  it('插件卸载后监听器撤销，恢复直通', async () => {
    await startCordisRuntime({
      filename: path.join(tempDir, 'cordis.yml'),
      baseDir: tempDir,
      moduleLoader: testModuleLoader,
      hostServiceImporter: testHostServiceImporter,
    });
    await loadListenerPlugin(
      'short-circuit',
      `async () => ({ isError: false, value: { cached: true } })`,
    );
    await removePlugin('short-circuit');
    let bodyRuns = 0;
    const result = await runCordisToolExecuteAround({
      exec: buildExec(new AbortController().signal),
      body: async () => {
        bodyRuns += 1;
        return 'after-remove';
      },
    });
    expect(result).toEqual({ ok: true, value: 'after-remove', replayed: false });
    expect(bodyRuns).toBe(1);
  });
});
