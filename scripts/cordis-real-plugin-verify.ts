/**
 * 真实插件端到端验收入口（供 Electron 主进程执行，非 jest）。
 *
 * 覆盖 M1 验收链路（走产品真实链路，不桩化任何服务）：
 *   真实 DSH 官方插件包目录 → 产品清单识别 → cordis 运行时激活
 *   → 贡献注册 → 聚合桥投影 → 宿主工具形状 → 工具执行
 *
 * 与 jest 单测的分工：jest 跑在 CJS 沙箱里无法加载真实 ESM 插件包，
 * 因此「真实包能否加载/执行」必须在 Electron 真实环境验证，本文件即该入口。
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  disposeCordisRuntime,
  insertPlugin,
  startCordisRuntime,
} from '../src/main/utils/aiRuntime/ide/plugins/cordis/cordisRuntime';
import {
  projectCordisContributions,
  toPluginCommandItems,
  toPluginSkillItems,
  toPluginToolItems,
} from '../src/main/utils/aiRuntime/ide/plugins/cordis/aggregateBridge';
import { executeCordisTool } from '../src/main/utils/aiRuntime/ide/plugins/cordis/services/cordisToolsAdapter';
import {
  configureDshSessionCwdResolver,
  configureDshSessionScopeResolver,
} from '../src/main/utils/aiRuntime/ide/plugins/cordis/services/dshSessionCompat';
import { listSessionProjectionKeys } from '../src/main/utils/aiRuntime/ide/plugins/cordis/services/cordisHostServiceMount';
import { listServiceCatalog } from '../src/main/utils/aiRuntime/ide/plugins/cordis/cordisServiceCatalog';
import { convertPluginManifest } from '../src/main/utils/aiRuntime/ide/plugins/cordis/pluginManifestConvert';
import { isRecognizedPluginDirectorySync } from '../src/main/utils/aiRuntime/ide/plugins/pluginFs';

/** 验收结果 */
export interface RealPluginVerifyResult {
  /** 运行时是否启动 */
  started: boolean;
  /** 插件包名与版本 */
  pkg: string;
  /** 入口模块是否存在 */
  entryExists: boolean;
  /** 插件静态声明名 */
  pluginName: string | undefined;
  /** 插件 inject 依赖 */
  pluginInject: string[] | undefined;
  /** 插入结果 */
  inserted: { id: string; active: boolean; reason?: string };
  /** 插件 apply 期间注册的投影键（证明 apply 真的执行了） */
  projections: string[];
  /** 投影出的工具名 */
  rawTools: string[];
  /** 宿主视图工具形状 */
  hostTools: Array<{ name: string; hasSchema: boolean; execution: string }>;
  /** 技能数与命令数 */
  hostSkills: number;
  hostCommands: number;
  /** 工具执行结果 */
  executeOutput?: unknown;
  /** 工具执行错误 */
  executeError?: string;
  /** 产品清单识别结论（安装目录视角） */
  productManifest?: {
    recognized: boolean;
    format: string | null;
    entryModule: string | null;
    error?: string;
  };
  /** 运行时实际提供的服务键（诊断服务面覆盖度） */
  providedServices?: string[];
  /** 插件 inject 中宿主未提供的服务（空数组表示依赖全部满足） */
  missingServices?: string[];
}
/**
 * 按插件包名给出验收配置（各插件的 Config schema 必填项不同）
 *
 * @param pkgName 插件包名
 * @returns 传給插件的配置
 */
function resolveVerifyConfig(pkgName: string): Record<string, unknown> {
  if (pkgName === '@deepseek-ai/dsh-tool-todo') {
    return { allowParallelInProgress: true };
  }
  return {};
}

/** 验收调用计划 */
interface VerifyInvocation {
  /** 工具名 */
  name: string;
  /** 调用参数 */
  args: Record<string, unknown>;
}

/**
 * 按插件包名给出验收调用计划（无匹配工具时返回 null）
 *
 * @param pkgName 插件包名
 * @param availableTools 已注册工具名
 * @returns 调用计划
 */
function resolveVerifyInvocation(
  pkgName: string,
  availableTools: readonly string[],
): VerifyInvocation | null {
  if (pkgName === '@deepseek-ai/dsh-tool-todo' && availableTools.includes('todo_write')) {
    return {
      name: 'todo_write',
      args: {
        todos: [
          { content: '写实现', status: 'completed' },
          { content: '跑验证', status: 'in_progress' },
        ],
      },
    };
  }
  if (pkgName === '@deepseek-ai/dsh-tool-bash' && availableTools.includes('bash')) {
    return { name: 'bash', args: { command: 'echo cordis-ok', description: '验证执行通道' } };
  }
  if (pkgName === '@deepseek-ai/dsh-tool-pwsh' && availableTools.includes('pwsh')) {
    return { name: 'pwsh', args: { command: 'Write-Output cordis-ok', description: '验证执行通道' } };
  }
  if (pkgName === '@deepseek-ai/dsh-tool-fs' && availableTools.includes('read')) {
    // info 读自身 package.json：证明 fs 服务与工具执行链路真实可用
    return { name: 'read', args: { file_path: 'package.json' } };
  }
  if (pkgName === '@deepseek-ai/dsh-tool-jobs' && availableTools.includes('job_list')) {
    return { name: 'job_list', args: {} };
  }
  return null;
}

/**
 * 执行真实插件端到端验收
 *
 * @param pkgDir 插件包所在目录
 * @param baseDir 运行时基址
 * @returns 验收结果
 */
export async function runRealPluginVerify(
  pkgDir: string,
  baseDir: string,
): Promise<RealPluginVerifyResult> {
  const result: RealPluginVerifyResult = {
    started: false,
    pkg: '',
    entryExists: false,
    pluginName: undefined,
    pluginInject: undefined,
    inserted: { id: '', active: false },
    projections: [],
    rawTools: [],
    hostTools: [],
    hostSkills: 0,
    hostCommands: 0,
  };

  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    main: string;
  };
  result.pkg = `${pkg.name}@${pkg.version}`;
  const entryPath = path.join(pkgDir, pkg.main);
  result.entryExists = fs.existsSync(entryPath);

  // info 产品侧第 1 关：安装目录必须被识别为插件
  try {
    const converted = convertPluginManifest(pkgDir);
    result.productManifest = {
      recognized: isRecognizedPluginDirectorySync(pkgDir),
      format: converted.format,
      entryModule: converted.entryModule,
    };
  } catch (error) {
    result.productManifest = {
      recognized: isRecognizedPluginDirectorySync(pkgDir),
      format: null,
      entryModule: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  // info 产品侧第 2 关（运行态扫描产出插件视图）由 jest 用例覆盖：
  // info 该模块依赖 electron 应用上下文，纳入本脚本会显著放大打包模块图
  await startCordisRuntime({ filename: path.join(baseDir, 'cordis-verify.yml'), baseDir });
  result.started = true;

  const mod = require(entryPath) as { name?: string; inject?: string[] };
  result.pluginName = mod.name;
  result.pluginInject = mod.inject;

  const pluginId = `real-${pkg.name.replace(/^@[^/]+\//, '')}`;
  result.inserted = await insertPlugin({
    id: pluginId,
    modulePath: new URL(`file://${entryPath.replace(/\\/g, '/')}`).href,
    config: resolveVerifyConfig(pkg.name),
  });
  // info 投影键取自运行时内官方服务（插件 apply 是否真的执行到注册）
  result.projections = listSessionProjectionKeys();
  // info 服务面覆盖度：宿主实际提供的服务键 + 插件依赖缺口
  const catalog = listServiceCatalog();
  result.providedServices = catalog.filter((entry) => entry.provided).map((entry) => entry.key);
  result.missingServices = (result.pluginInject ?? []).filter(
    (key) => !result.providedServices?.includes(key),
  );

  const snapshot = projectCordisContributions();
  result.rawTools = snapshot.tools.map((tool) => tool.name);
  result.hostTools = toPluginToolItems(snapshot).map((tool) => ({
    name: tool.name,
    hasSchema: tool.inputSchema?.type === 'object',
    execution: tool.execution.kind,
  }));
  result.hostSkills = toPluginSkillItems(snapshot).length;
  result.hostCommands = toPluginCommandItems(snapshot).length;

  // info 调用真实工具：验证插件 execute 与宿主执行通道
  const invoke = resolveVerifyInvocation(pkg.name, result.rawTools);
  if (invoke) {
    // info 模拟产品接线：执行期注入会话作用域与工作目录（插件 header.cwd 来源）
    configureDshSessionScopeResolver(() => 'verify-thread');
    configureDshSessionCwdResolver(() => process.cwd());
    try {
      result.executeOutput = await executeCordisTool({
        pluginId,
        name: invoke.name,
        args: invoke.args,
      });
    } catch (error) {
      result.executeError = error instanceof Error ? error.message : String(error);
    } finally {
      configureDshSessionScopeResolver(() => null);
      configureDshSessionCwdResolver(() => null);
    }
  }

  await disposeCordisRuntime();
  return result;
}
