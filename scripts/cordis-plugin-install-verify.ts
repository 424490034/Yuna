/**
 * 插件安装链路端到端验收入口（供 Electron 主进程执行，非 jest）。
 *
 * 覆盖产品安装语义：本地目录 → 完整性校验（信任策略）→ 兼容性校验 → 构建门控
 *   → 落位用户插件根 → 激活贡献 → 运行态聚合（工具/技能/命令）
 *
 * 与 cordis-real-plugin-verify.ts（运行时直接插入）的分工：本入口走 PluginManagerService
 * 完整安装链路，验证第三方插件「装得进、认得出、贡献可见」。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { installPluginFromDirectoryWithTrust, setUserPluginsRoot } from '../src/main/utils/aiRuntime/ide/plugins/PluginManagerService';
import { getPluginRuntimeState } from '../src/main/utils/aiRuntime/ide/plugins/pluginRuntimeService';
import { awaitPluginRuntimeSettledAsync } from '../src/main/utils/aiRuntime/ide/plugins/pluginRuntimeController';
import { readCordisPackageMetaSync } from '../src/main/utils/aiRuntime/ide/plugins/pluginFs';

/** 安装验收结果 */
export interface PluginInstallVerifyResult {
  /** 插件目录 */
  sourceDir: string;
  /** 包名 */
  pkg: string | null;
  /** 清单识别形态 */
  format: string | null;
  /** 安装是否成功 */
  installOk: boolean;
  /** 安装错误 */
  installError?: string;
  /** 安装落位目录 */
  installDir?: string;
  /** 运行态贡献摘要 */
  runtime?: {
    /** 贡献视图（含 cordis 插件基础视图） */
    pluginNames: string[];
    /** 工具贡献 */
    tools: Array<{ name: string; hasSchema: boolean }>;
    /** 技能贡献 */
    skills: Array<{ name: string }>;
    /** 命令贡献 */
    commands: Array<{ name: string }>;
  };
  /** 致命错误 */
  fatal?: string;
}

/**
 * 执行安装验收（指定插件目录）
 *
 * @param sourceDir 插件源目录（绝对路径）
 * @param cacheDir 结果缓存目录
 * @returns 验收结果
 */
export async function runPluginInstallVerify(
  sourceDir: string,
  cacheDir: string,
): Promise<PluginInstallVerifyResult> {
  const meta = readCordisPackageMetaSync(sourceDir);
  const result: PluginInstallVerifyResult = {
    sourceDir,
    pkg: meta?.name ?? null,
    format: meta ? 'cordis-package' : null,
    installOk: false,
  };
  // info 安装根隔离到临时目录：走完整产品安装链路，不污染真实 userData
  const pluginsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugins-verify-'));
  setUserPluginsRoot(pluginsRoot);
  try {
    const installed = await installPluginFromDirectoryWithTrust({
      sourceDir,
      scope: 'user',
      allowUntrusted: true,
    });
    result.installOk = installed.ok;
    if (!installed.ok) {
      result.installError = installed.error;
      return result;
    }
    // info 落位目录 = 用户根/<basename>
    const installDir = path.join(pluginsRoot, path.basename(sourceDir));
    result.installDir = installDir;
    // info 激活（含依赖物化）为异步任务：先等运行时收敛再聚合贡献
    await awaitPluginRuntimeSettledAsync();
    const runtime = await getPluginRuntimeState(null);
    const related = runtime.plugins.filter(
      (p) => p.pluginName === result.pkg || path.basename(p.installDir) === path.basename(sourceDir),
    );
    result.runtime = {
      pluginNames: related.map((p) => p.pluginName),
      tools: runtime.tools.map((t) => ({ name: t.name, hasSchema: t.inputSchema != null })),
      skills: runtime.skills.map((s) => ({ name: s.name })),
      commands: runtime.commands.map((c) => ({ name: c.name })),
    };
    return result;
  } catch (error) {
    result.fatal = error instanceof Error ? error.stack : String(error);
    return result;
  } finally {
    // info 验收后复位安装根并清理临时目录（PLUGIN_VERIFY_KEEP=1 时保留供落盘诊断）
    setUserPluginsRoot(null);
    if (process.env.PLUGIN_VERIFY_KEEP !== '1') {
      try {
        fs.rmSync(pluginsRoot, { recursive: true, force: true });
      } catch {
        // 清理失败不影响验收结果
      }
    } else {
      result.installDir = pluginsRoot;
    }
  }
}
