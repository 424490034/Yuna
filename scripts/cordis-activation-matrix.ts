/**
 * 插件激活矩阵验收（Electron 主进程执行，非 jest）。
 *
 * 目的：把「逐个插件手工验证」收敛成一次可重复的矩阵门禁——
 *   1. 对 npm 依赖树内全部官方能力插件（tool 家族等）逐包执行
 *      兼容性判定 → 运行时插入 → 激活态与依赖缺口结论
 *   2. 以「inject ⊆（宿主已提供 ∪ 客户端 UI 排除清单）」为放行规则；
 *      不满足即判红，说明宿主服务面确有缺口
 *
 * 与 jest 的分工：真实 ESM 插件包无法在 CJS 沙箱内加载，必须在 Electron 真实环境验证。
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  disposeCordisRuntime,
  insertPlugin,
  startCordisRuntime,
} from '../src/main/utils/aiRuntime/ide/plugins/cordis/cordisRuntime';
import { projectCordisContributions } from '../src/main/utils/aiRuntime/ide/plugins/cordis/aggregateBridge';
import { readProvidedServiceKeys } from '../src/main/utils/aiRuntime/ide/plugins/cordis/cordisServiceCatalog';
import { convertPluginManifest } from '../src/main/utils/aiRuntime/ide/plugins/cordis/pluginManifestConvert';
import { evaluatePluginCompatibility } from '../src/main/utils/aiRuntime/ide/plugins/pluginCompatibilityCore';
import { readPluginInjectSync } from '../src/main/utils/aiRuntime/ide/plugins/pluginCompatibilityRuntime';
import {
  isEntryInsidePluginRoot,
  resolvePluginEntryModulePath,
} from '../src/main/utils/aiRuntime/ide/plugins/pluginEntryResolve';

/** 单插件激活超时（毫秒）：连接器类插件激活期会联网下载 CLI，必须设上限 */
const ACTIVATION_TIMEOUT_MS = 20_000;

/** 单个插件的验收结论 */
export interface MatrixRow {
  /** 包名与版本 */
  pkg: string;
  /** 插件声明的依赖服务 */
  inject: string[] | null;
  /** 兼容性判定：缺失的宿主服务 */
  missingServices: string[];
  /** 客户端 UI 范畴的依赖（按不适用处理） */
  clientOnlyServices: string[];
  /** 运行时是否进入 ACTIVE */
  active: boolean;
  /** 未激活原因 */
  reason?: string;
  /** 该插件注册的贡献（工具/命令/技能名） */
  tools: string[];
  /** 是否通过门禁（依赖满足且激活成功） */
  pass: boolean;
}

/** 矩阵汇总 */
export interface MatrixReport {
  /** 宿主已提供服务键 */
  providedServices: string[];
  /** 逐插件结论 */
  rows: MatrixRow[];
  /** 未通过包名 */
  failed: string[];
  /** 是否全绿 */
  allPassed: boolean;
}

/**
 * 按包名给出插件配置（各插件 Config schema 必填项不同）
 *
 * 取值口径与官方部署组合一致：必需项按宿主实际提供的能力填写，
 * 例如子代理工具必须指向宿主已注册的传输提供者（spawn）。
 *
 * 说明：需要外部 CLI 的连接器（feishu 的 lark-cli、dingtalk 的 dws 等）在缺省配置下
 * 会在激活期联网下载二进制，联网不可用时表现为激活挂起，与宿主服务面是否完备无关。
 * 因此这里给出 `binDir` 指向本地桩可执行文件，使门禁只判定服务面与激活链路。
 *
 * @param pkgName 包名
 * @param stubBinDir 本地桩可执行目录（含各连接器所需的可执行文件）
 * @returns 传給插件的配置
 */
function resolveConfig(pkgName: string, stubBinDir: string): Record<string, unknown> {
  if (pkgName === '@deepseek-ai/dsh-tool-todo') {
    return { allowParallelInProgress: true };
  }
  if (pkgName === '@deepseek-ai/dsh-tool-jobs') {
    // info 必填：连续唤醒次数上限
    return { maxConsecutiveWakes: 3 };
  }
  if (pkgName === '@deepseek-ai/dsh-tool-subagent') {
    // info 必填：provider 必须是宿主已注册的子代理传输名（见宿主挂载的 spawn/fork 提供者）；
    // info maxDepth 为子代理嵌套深度上限
    return { provider: 'spawn', toolName: 'subagent', maxDepth: 2 };
  }
  if (pkgName === '@deepseek-ai/dsh-feishu') {
    // info 必填：CLI 所在目录（缺省会触发联网下载并阻塞激活）
    return { binDir: stubBinDir };
  }
  if (pkgName === '@deepseek-ai/dsh-dingtalk') {
    // info 可选：dws 所在目录（缺省同样会触发下载）
    return { binDir: stubBinDir };
  }
  return {};
}

/**
 * 准备连接器所需的桩可执行目录（避免激活期联网下载二进制）
 *
 * @param baseDir 运行时基址（桩目录建在其下）
 * @returns 桩目录绝对路径与需放置的可执行文件名
 */
function prepareStubBinDir(baseDir: string): string {
  const stubBinDir = path.join(baseDir, 'stub-bin');
  fs.mkdirSync(stubBinDir, { recursive: true });
  // info 只要求文件存在且可执行：连接器仅在 `installed()` 时做存在性判定
  const names =
    process.platform === 'win32' ? ['lark-cli.exe', 'dws.exe', 'wecom-cli.exe'] : ['lark-cli', 'dws', 'wecom-cli'];
  for (const name of names) {
    const target = path.join(stubBinDir, name);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, '', 'utf8');
      if (process.platform !== 'win32') {
        fs.chmodSync(target, 0o755);
      }
    }
  }
  return stubBinDir;
}

/**
 * 枚举依赖树内的插件包目录
 *
 * @param root 仓库根目录
 * @param scope 包名清单（缺省为官方 tool 家族）
 * @returns 包目录与包名
 */
function resolvePackageDirs(
  root: string,
  scope: readonly string[],
): Array<{ name: string; dir: string }> {
  const out: Array<{ name: string; dir: string }> = [];
  for (const pkgName of scope) {
    const shortName = pkgName.replace(/^@deepseek-ai\//, '');
    const dir = path.join(root, 'node_modules', '@deepseek-ai', shortName);
    // info node_modules 可能为 junction：按 package.json 存在与否判定包目录
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      out.push({ name: pkgName, dir });
    }
  }
  return out;
}

/** 官方能力插件矩阵范围（tool 家族全量） */
export const TOOL_FAMILY_PACKAGES: readonly string[] = [
  '@deepseek-ai/dsh-tool-todo',
  '@deepseek-ai/dsh-tool-fs',
  '@deepseek-ai/dsh-tool-bash',
  '@deepseek-ai/dsh-tool-pwsh',
  '@deepseek-ai/dsh-tool-jobs',
  '@deepseek-ai/dsh-tool-skill',
  '@deepseek-ai/dsh-tool-goal',
  '@deepseek-ai/dsh-tool-subagent',
  '@deepseek-ai/dsh-tool-subagent-control',
];

/**
 * connector 家族矩阵范围（inject 事实，取自各包 src/index.ts 的 `export const inject`）
 *
 * - dingtalk / feishu：cliAccounts + skills (+ subprocess)
 * - tencent-meeting / wecom：cliAccounts + upstreamSkills
 * - notion / linear / tencent-docs：mcpManager + systemPrompt
 *
 * 这些包不在默认依赖树，安装后才参与矩阵；未安装时 resolvePackageDirs 自动跳过。
 */
export const CONNECTOR_FAMILY_PACKAGES: readonly string[] = [
  '@deepseek-ai/dsh-dingtalk',
  '@deepseek-ai/dsh-feishu',
  '@deepseek-ai/dsh-tencent-meeting',
  '@deepseek-ai/dsh-wecom',
  '@deepseek-ai/dsh-notion',
  '@deepseek-ai/dsh-linear',
  '@deepseek-ai/dsh-tencent-docs',
];

/** 全量矩阵范围（tool 家族 + connector 家族） */
export const FULL_PLUGIN_MATRIX: readonly string[] = [
  ...TOOL_FAMILY_PACKAGES,
  ...CONNECTOR_FAMILY_PACKAGES,
];

/**
 * 解析插件入口模块的绝对路径
 *
 * 官方 bundle 的 `cordis.patch.yml` 常以裸包名作为 insert 入口（如 `@deepseek-ai/dsh-feishu`），
 * 这类入口需在插件依赖内解析；相对/绝对路径则直接按插件目录拼接。
 *
 * @param pluginDir 插件安装目录
 * @param entryModule 入口声明
 * @returns 入口文件绝对路径；无法解析为 null
 */
function resolveEntryModulePath(pluginDir: string, entryModule: string): string | null {
  const resolved = resolvePluginEntryModulePath(pluginDir, entryModule);
  return resolved && isEntryInsidePluginRoot(pluginDir, resolved) ? resolved : null;
}

/**
 * 执行激活矩阵验收
 *
 * @param root 仓库根目录
 * @param baseDir 运行时基址
 * @param scope 验收包范围
 * @returns 矩阵报告
 */
export async function runActivationMatrix(
  root: string,
  baseDir: string,
  scope: readonly string[] = TOOL_FAMILY_PACKAGES,
): Promise<MatrixReport> {
  await startCordisRuntime({ filename: path.join(baseDir, 'cordis-matrix.yml'), baseDir });
  const providedServices = readProvidedServiceKeys();
  // info 连接器所需的 CLI 桩目录：避免激活期联网下载导致矩阵不可复现
  const stubBinDir = prepareStubBinDir(baseDir);
  const rows: MatrixRow[] = [];

  for (const { name, dir } of resolvePackageDirs(root, scope)) {
    const version = (() => {
      try {
        const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
          version?: string;
        };
        return pkg.version ?? '0.0.0';
      } catch {
        return '0.0.0';
      }
    })();
    const inject = readPluginInjectSync(dir);
    const compatibility = evaluatePluginCompatibility({ inject, providedServices });
    let converted: ReturnType<typeof convertPluginManifest> | null = null;
    try {
      converted = convertPluginManifest(dir);
    } catch {
      converted = null;
    }
    const pluginId = `matrix-${name.replace(/^@[^/]+\//, '')}`;
    let active = false;
    let reason: string | undefined;
    const entryPath = converted?.entryModule ? resolveEntryModulePath(dir, converted.entryModule) : null;
    if (entryPath) {
      // info 逐个插件设定超时：连接器类插件激活期会尝试下载 CLI，联网不可用时不得无限挂起
      const result = await Promise.race([
        insertPlugin({
          id: pluginId,
          modulePath: new URL(`file://${entryPath.replace(/\\/g, '/')}`).href,
          config: resolveConfig(name, stubBinDir),
        }),
        new Promise<{ active: false; reason: string }>((resolve) => {
          const timer = setTimeout(
            () => resolve({ active: false, reason: 'activation-timeout' }),
            ACTIVATION_TIMEOUT_MS,
          );
          if (typeof timer.unref === 'function') {
            timer.unref();
          }
        }),
      ]);
      active = result.active;
      reason = result.reason;
    } else {
      reason = converted?.entryModule ? `entry-unresolved:${converted.entryModule}` : 'no-entry-module';
    }
    const snapshot = projectCordisContributions();
    const tools = snapshot.tools
      .filter((tool) => tool.pluginId === pluginId)
      .map((tool) => tool.name);
    rows.push({
      pkg: `${name}@${version}`,
      inject,
      missingServices: compatibility.missingServices,
      clientOnlyServices: compatibility.clientOnlyServices,
      active,
      ...(reason ? { reason } : {}),
      tools,
      pass: compatibility.compatible && active,
    });
  }

  await disposeCordisRuntime();
  const failed = rows.filter((row) => !row.pass).map((row) => row.pkg);
  return {
    providedServices,
    rows,
    failed,
    allPassed: failed.length === 0,
  };
}
