/**
 * 服务面挂载可行性探测（Electron 主进程执行）。
 *
 * 目的：对依赖树内每个 `@deepseek-ai/dsh-*` 包，在真实 cordis Context 上
 * 实际尝试「动态 import → 取默认导出 → 实例化」，用实测结果取代人工猜测：
 *   - ok        ：构造函数可在根 Context 上成功执行（服务已注册）
 *   - need-deps ：构造抛错，原因是缺少上游服务（需先挂依赖）
 *   - not-plugin：默认导出不是可构造的插件/服务（纯类型或工具包）
 *   - import-fail：模块导入失败
 */
import fs from 'node:fs';
import path from 'node:path';

/** 单个包的探测结论 */
export interface MountProbeResult {
  /** 包名 */
  pkg: string;
  /** 结论 */
  verdict: 'ok' | 'need-deps' | 'not-plugin' | 'import-fail';
  /** 失败原因（截断） */
  reason?: string;
  /** 实例化后是否在 context 上出现新增服务键 */
  providedKey?: string;
}

/** 需要跳过的内部/非服务包前缀 */
const SKIP_PATTERNS = [/^node-addon-/, /^cordis-plugin-/, /^cosmokit$/, /^schemastery$/];

/**
 * 枚举 node_modules 下全部 @deepseek-ai 包名
 *
 * @param root 仓库根目录
 * @returns 包名数组
 */
function listDshPackages(root: string): string[] {
  const scopeDir = path.join(root, 'node_modules', '@deepseek-ai');
  if (!fs.existsSync(scopeDir)) {
    return [];
  }
  // info node_modules 可能为 junction（符号链接），isDirectory() 对链接条目返回 false，
  // info 故按「子目录内存在 package.json」判定包目录
  return fs
    .readdirSync(scopeDir)
    .filter((name) => !SKIP_PATTERNS.some((pattern) => pattern.test(name)))
    .filter((name) => fs.existsSync(path.join(scopeDir, name, 'package.json')))
    .map((name) => `@deepseek-ai/${name}`)
    .sort();
}

/**
 * 读取 context 上当前已注册的服务键集合
 *
 * @param ctx cordis 根 Context
 * @returns 服务键数组
 */
function readServiceKeys(ctx: unknown): string[] {
  const reflect = (ctx as { reflect?: { store?: Record<string, unknown> } }).reflect;
  const store = reflect?.store;
  if (!store) {
    return [];
  }
  const keys = new Set<string>();
  for (const impl of Object.values(store)) {
    const name = (impl as { name?: unknown }).name;
    if (typeof name === 'string') {
      keys.add(name);
    }
  }
  return [...keys];
}

/**
 * 执行挂载可行性探测
 *
 * @param root 仓库根目录
 * @returns 每个包的探测结论
 */
export async function runMountProbe(root: string): Promise<MountProbeResult[]> {
  const { Context } = await import('@deepseek-ai/cordis');
  const ctx = new Context();
  const results: MountProbeResult[] = [];

  for (const pkg of listDshPackages(root)) {
    let mod: { default?: unknown };
    try {
      mod = (await import(pkg)) as { default?: unknown };
    } catch (error) {
      results.push({
        pkg,
        verdict: 'import-fail',
        reason: String(error instanceof Error ? error.message : error).slice(0, 160),
      });
      continue;
    }
    const ctor = mod.default;
    if (typeof ctor !== 'function') {
      results.push({ pkg, verdict: 'not-plugin', reason: 'default export is not constructable' });
      continue;
    }
    const before = new Set(readServiceKeys(ctx));
    try {
      // info 统一按 (ctx, config) 构造；服务自身会忽略多余参数
      new (ctor as new (c: unknown, cfg?: unknown) => unknown)(ctx, undefined);
      const after = readServiceKeys(ctx);
      const added = after.find((key) => !before.has(key));
      results.push({ pkg, verdict: 'ok', ...(added ? { providedKey: added } : {}) });
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error).slice(0, 200);
      const needDeps = /cannot get|inactive context|without inject|not registered|service .* has been/i.test(
        message,
      );
      results.push({ pkg, verdict: needDeps ? 'need-deps' : 'not-plugin', reason: message });
    }
  }

  await ctx.fiber.dispose();
  return results;
}
