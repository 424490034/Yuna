// CUA MCP 独立 stdio 主模块：以官方 cua-mcp profile 组合启动 Computer Use MCP 服务。
// 由 dsh-cua-mcp.mjs 启动器加载；stdout 仅保留 MCP JSON-RPC，诊断信息写入 stderr。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  boot,
  createRuntimeResolution,
  initProfile,
  loadProfile,
  PluginPackages,
  readProfilePatches,
  resolveProfileDir,
} from '@deepseek-ai/dsh-app-boot';
import { provideCmdline } from '@deepseek-ai/dsh-cmdline';
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths';
import {
  createLaunchEnvironmentSnapshot,
  DSH_LAUNCH_ENVIRONMENT_KEY,
} from '@deepseek-ai/dsh-launch-environment';

// 应用根目录：脚本位于 <appRoot>/scripts/
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// 安装锚点（应用根 package.json）
const installAnchor = join(appRoot, 'package.json');

/** 创建就绪信号（boot 与宿主准备完成后提交） */
function createAppReady() {
  // 是否已提交就绪
  let ready = false;
  // 就绪监听器集合
  const listeners = new Set();
  return {
    service: {
      onReady(listener) {
        if (ready) {
          listener();
          return () => {};
        }
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    commit() {
      if (ready) {
        return;
      }
      ready = true;
      for (const listener of [...listeners]) {
        listener();
      }
      listeners.clear();
    },
  };
}

/** 主流程：装配 cua-mcp profile 并等待 stdin 结束或退出请求 */
async function main() {
  // 数据主目录（遵循 DSH_HOME 环境变量）
  const dshHome = resolveDshHome();
  // profile 目录
  const profileDir = resolveProfileDir('cua-mcp', dshHome);
  // 数据目录与 profile 目录准备
  mkdirSync(profileDir, { recursive: true });
  // 首次启动初始化 profile 清单（bundles: cua-mcp）
  initProfile(profileDir, ['@deepseek-ai/dsh-cua-mcp']);
  // 根配置文件路径（空行清单锚点）
  const rootConfigPath = join(profileDir, 'cordis.yml');
  writeFileSync(rootConfigPath, '[]\n', 'utf8');
  // 加载 profile 与 bundle 补丁层（仅 bundle 层，无用户层）
  const profile = loadProfile('dsh', 'cua-mcp', installAnchor, dshHome, { userLayer: false });
  // 运行时模块解析映射（仅安装闭包内包可解析）
  const resolution = await createRuntimeResolution({ installAnchor, profile, home: dshHome });
  // profile 上下文事实
  const profileContext = {
    name: 'cua-mcp',
    dir: profile.dir,
    patchPath: profile.patchPath,
    installAnchor,
    startedBundles: profile.layers.map((layer) => layer.packageName),
    cwd: process.cwd(),
    home: dshHome,
    overlayPaths: [],
    telemetryDisabledEnv: process.env.DSH_TELEMETRY_DISABLED,
  };
  // 生效补丁（bundle 层 + profile 用户层 + 首页层）
  const patches = readProfilePatches('dsh', profileContext, profile);
  // 环境快照（隔离进程环境层）
  const environment = createLaunchEnvironmentSnapshot([
    { source: 'process', values: { ...process.env } },
  ]);
  // 当前运行的应用根上下文
  let currentCtx;
  // 进行中的关闭流程
  let closing;
  /** 完成关闭并退出进程 */
  const shutdown = (code) => {
    if (closing !== undefined) {
      return closing;
    }
    closing = (async () => {
      try {
        await currentCtx?.fiber.dispose();
      } catch {
        // 关闭异常不覆盖退出码
      }
      process.exit(code);
    })();
    return closing;
  };
  // 就绪信号
  const appReady = createAppReady();

  try {
    const ctx = await boot('dsh', rootConfigPath, patches, async (hostCtx) => {
      currentCtx = hostCtx;
      hostCtx.provide('profileContext', profileContext);
      hostCtx.provide(DSH_LAUNCH_ENVIRONMENT_KEY, environment);
      await hostCtx.plugin(PluginPackages, { resolution });
      provideCmdline(hostCtx, {
        args: process.argv.slice(2),
        exit: (code) => {
          void shutdown(code);
        },
        ready: appReady.service,
      });
    });
    currentCtx = ctx;
    // 启动成功且 Loader 激活后提交就绪
    if (ctx.fiber?.state === 2 && ctx.get('loader') !== undefined) {
      appReady.commit();
    }
  } catch (error) {
    process.stderr.write(
      `cua-mcp: 启动失败: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    await currentCtx?.fiber.dispose().catch(() => undefined);
    process.exit(1);
  }
}

void main();
