/**
 * cordisHostServiceMount — 把官方能力服务挂到 cordis 根 Context。
 *
 * 背景：DSH 生态插件的 `inject` 高频依赖 sessionProjections / systemPrompt
 * 等服务（实测统计 sessionProjections 35 / systemPrompt 33 次），缺少任一都只会让插件 fiber 停在非激活态。
 * 本模块直接实例化官方服务实现，使插件无需改写即可在 IDE 内激活。
 *
 * 约束：
 *   - 服务实现来自官方公开包，本仓不复制其内部逻辑
 *   - 官方包为纯 ESM，缺省用动态 import 加载；jest 沙箱由调用方注入导入器
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '@deepseek-ai/cordis';

import { aiLogger } from '../../../../../logger';
import type { DshHostServiceImporter, DshHostServiceModules } from '../cordisRuntime.types';
import { asPluginFunctionModule, asServiceConstructor } from '../cordisRuntime.types';
import type { CordisBundlePatchRow } from '../cordisBaseBundlePatch';
import {
  createCordisApprovalService,
  resetCordisApprovalResolver,
  type CordisEventsContext,
} from './cordisApprovalService';
import {
  createCordisUserQuestionService,
  resetCordisUserQuestionAnswerer,
  type CordisQuestionsContext,
} from './cordisUserQuestionService';
import {
  createCordisWorkingDirectoryService,
  resetCordisSessionDirectoryResolver,
  type CordisWorkingDirectoryContext,
  type CordisWorkingDirectoryService,
} from './cordisWorkingDirectoryService';
import { createCordisConnectionService, resetCordisConnection } from './cordisConnectionService';
import { attachDshHostJobController } from './dshHostProcess';
import { resetCordisSkillsWorkspaceDirectory, configureCordisSkillsWorkspaceDirectory } from './cordisSkillsAdapter';
import { settleCordisWebServerOrigin } from '../cordisWebServerOrigin';
import { resetServiceCatalog, setProvidedServiceKeys } from '../cordisServiceCatalog';
import { listCatalogServiceKeys } from '../cordisServiceCatalog';
import { setCordisLlmRuntimeSource, attachCordisLlmModelsWatcher, resetCordisLlmRuntimeSource } from '../cordisLlmModelsRegistry';
import { resetCordisLlmStreamSource, setCordisLlmStreamSource } from '../../../../core/cordisLlmBridgeTypes';
import { mountCordisProfileBridge, resolveDataHome } from './cordisProfileBridge';
import { mountHostRows } from '../cordisHostComposition';
import { createDshSpeechService } from './dshSpeechService';
import { sanitizePersistedConfig, unwrapVolatileConfig } from './cordisConfigAdapter';
import { setCordisWebServerRoutes, resetCordisWebServerRoutes } from './cordisWebServerRoutes';
import { getSharedPluginState } from '../../sharedPluginState';
import { composeBundleRows } from './cordisBundleOverlay';
import { mountBundleRows } from './cordisBundleMount';
import {
  currentDshSessionThreadId,
  getDshAgentFacade,
  hasAgentScopedListeners,
  readAgentScopedListeners,
} from './dshSessionCompat';
import { emitCordisSettingsDocumentUpdated } from '../cordisEventBus';
import { invalidateDshTypertFastPath } from '../cordisTypertFastPath';
import { mountSharedTextureHostServices } from './cordisSharedTextureService';
import { hasCordisToolsService, provideLegacyCordisToolsService } from './cordisServiceHost';

/** 宿主服务挂载选项 */
export interface MountDshHostServicesOptions {
  /**
   * bundle 行驱动挂载（官方组合数据面；缺省启用）
   *
   * 启用后：官方行经 `loader.create` 挂载（dsh-base patch + 宿主 overlay），
   * 行覆盖的官方包不再走硬编码直挂清单；仅官方行未覆盖的包（fs/shell
   * 本地后端、webServer、agentDefaultModel 等）与宿主自研适配器保留直挂。
   * 置 false 回落旧直挂路径（回滚口）。
   */
  bundleRows?: boolean;
  /** root Include 配置文件绝对路径（生产入口传入；缺省回落旧直挂路径） */
  includeConfigPath?: string;
}

/** 官方服务包名（挂载结果按此记录，便于诊断） */
const HOST_SERVICE_PACKAGES = [
  '@deepseek-ai/dsh-session-projection',
  '@deepseek-ai/dsh-system-prompt',
  '@deepseek-ai/dsh-fs-local',
  '@deepseek-ai/dsh-subprocess-local',
  '@deepseek-ai/dsh-bash-local',
  '@deepseek-ai/dsh-pwsh-local',
  '@deepseek-ai/dsh-shell-env',
  '@deepseek-ai/dsh-agent',
  '@deepseek-ai/dsh-goal',
  '@deepseek-ai/dsh-session-store',
  '@deepseek-ai/dsh-host-webserver',
  '@deepseek-ai/dsh-agent-default-model',
  '@deepseek-ai/dsh-api-settings-controller',
] as const;

/** 已挂载的宿主服务实例引用（跨 chunk 共享单例） */
const mountedHostServices = getSharedPluginState('cordisHostServiceMount.mountedServices', () => ({
  /** 已挂载的投影注册表实例（诊断读取投影键用） */
  mountedProjectionRegistry: undefined as { registrations?: Map<string, unknown> } | undefined,
  /** 已挂载的系统提示词服务实例（插件段读取用） */
  mountedSystemPrompt: undefined as { assemble?: (context?: unknown) => Promise<unknown> } | undefined,
  /** 已挂载的会话目录服务实例（宿主工作区根接线用） */
  mountedWorkingDirectory: undefined as CordisWorkingDirectoryService | undefined,
}));

/** 服务构造配置：不注入内建身份段与运行时快照段（IDE 自有身份与上下文体系） */
const SYSTEM_PROMPT_CONFIG = {
  includeHarnessIdentity: false,
  includeRuntimeContext: false,
} as const;

/**
 * 缺省导入器：原生动态 import（纯 ESM 官方包）
 *
 * 说明：所有包都用非字面量说明符导入，模块形状由挂载处按契约收窄，
 * 因此这里统一按 `DshHostServiceModules` 断言返回（各包导出形态互不相同）。
 *
 * @returns 已导入的官方服务模块集合
 */
const defaultImporter: DshHostServiceImporter = async () => {
  // info connector 家族包不在默认依赖树：按可选导入，缺失时回落 undefined 而不阻断其余服务
  // info 断言为服务模块形状：可选包（connector 家族 / PTC 运行时）结构各异，
  // info 由挂载处按具体契约再收窄
  const optionalImport = async (specifier: string): Promise<{ default: unknown } | undefined> => {
    try {
      return (await import(/* @vite-ignore */ specifier)) as { default: unknown };
    } catch {
      return undefined;
    }
  };
  // info 宿主必需服务：导入失败即抛错（缺失说明安装不完整，静默跳过会退化成「插件莫名不激活」）
  const requiredImport = async (specifier: string): Promise<{ default: unknown }> => {
    const loaded = (await import(/* @vite-ignore */ specifier)) as { default: unknown };
    return loaded;
  };
  const [
    sessionProjection,
    systemPrompt,
    fsLocal,
    subprocessLocal,
    jobsLocal,
    bashLocal,
    pwshLocal,
    shellEnv,
    agents,
    goals,
    sessions,
    llm,
    subagents,
    subagentSpawn,
    subagentFork,
    attachmentLocal,
    credentials,
    credentialsLocal,
    settings,
    sessionPersistence,
    sessionQuery,
    tokenMeter,
    compaction,
    toolResultPruner,
    sandbox,
    authorization,
    deepseekLlmApiExtensions,
    cliAccounts,
    upstreamSkills,
    mcpManager,
    webServer,
    agentDefaultModel,
    modelControllerModule,
  ] = await Promise.all([
    // info 统一用非字面量说明符导入：字面量会把官方包的声明文件拉进本仓类型程序，
    // info 其模块增强（针对新版线 llm/session）会污染 bridge 侧仍在使用的 rc.1 协议类型
    requiredImport('@deepseek-ai/dsh-session-projection'),
    requiredImport('@deepseek-ai/dsh-system-prompt'),
    requiredImport('@deepseek-ai/dsh-fs-local'),
    requiredImport('@deepseek-ai/dsh-subprocess-local'),
    requiredImport('@deepseek-ai/dsh-jobs-local'),
    requiredImport('@deepseek-ai/dsh-bash-local'),
    requiredImport('@deepseek-ai/dsh-pwsh-local'),
    requiredImport('@deepseek-ai/dsh-shell-env'),
    requiredImport('@deepseek-ai/dsh-agent'),
    requiredImport('@deepseek-ai/dsh-goal'),
    // info 会话存储由 dsh-session-store 提供 ctx.sessions（dsh-session 仅导出纯类型与工具）
    requiredImport('@deepseek-ai/dsh-session-store'),
    requiredImport('@deepseek-ai/dsh-llm'),
    requiredImport('@deepseek-ai/dsh-subagent'),
    requiredImport('@deepseek-ai/dsh-subagent-spawn-in-process'),
    requiredImport('@deepseek-ai/dsh-subagent-fork-in-process'),
    requiredImport('@deepseek-ai/dsh-attachment-local'),
    requiredImport('@deepseek-ai/dsh-credentials'),
    optionalImport('@deepseek-ai/dsh-credentials-local'),
    requiredImport('@deepseek-ai/dsh-settings'),
    requiredImport('@deepseek-ai/dsh-session-persistence'),
    requiredImport('@deepseek-ai/dsh-session-query'),
    requiredImport('@deepseek-ai/dsh-token-meter'),
    requiredImport('@deepseek-ai/dsh-compaction'),
    requiredImport('@deepseek-ai/dsh-compaction-tool-result-pruner'),
    requiredImport('@deepseek-ai/dsh-sandbox'),
    requiredImport('@deepseek-ai/dsh-authorization'),
    requiredImport('@deepseek-ai/dsh-deepseek-llm-api-extensions'),
    optionalImport('@deepseek-ai/dsh-cli-account'),
    optionalImport('@deepseek-ai/dsh-upstream-skills'),
    optionalImport('@deepseek-ai/dsh-mcp-manager'),
    // info 插件高频依赖：webServer 承载插件 HTTP 面板，agentDefaultModel 提供默认模型选择
    requiredImport('@deepseek-ai/dsh-host-webserver'),
    requiredImport('@deepseek-ai/dsh-agent-default-model'),
    // info 官方模型目录控制器（modelController：provider 分组目录 + 默认选择；消费宿主 llm registry=IDE 内部模型）
    optionalImport('@deepseek-ai/dsh-api-settings-controller'),
  ]);

  // info PTC 代码运行时（服务键 ptcRuntime）
  const ptcRuntimeModule = await optionalImport('@deepseek-ai/dsh-ptc-runtime');

  return {
    sessionProjection,
    systemPrompt,
    fsLocal,
    subprocessLocal,
    jobsLocal,
    bashLocal,
    pwshLocal,
    shellEnv,
    agents,
    goals,
    sessions,
    llm,
    subagents,
    subagentSpawn,
    subagentFork,
    attachmentLocal,
    credentials,
    settings,
    sessionPersistence,
    sessionQuery,
    tokenMeter,
    compaction,
    toolResultPruner,
    sandbox,
    authorization,
    // info PTC 代码运行时（服务键 ptcRuntime）
    ...(ptcRuntimeModule ? { ptcRuntime: ptcRuntimeModule } : {}),
    deepseekLlmApiExtensions,
    ...(credentialsLocal ? { credentialsLocal } : {}),
    ...(cliAccounts ? { cliAccounts } : {}),
    ...(upstreamSkills ? { upstreamSkills } : {}),
    ...(mcpManager ? { mcpManager } : {}),
    ...(webServer ? { webServer } : {}),
    ...(agentDefaultModel ? { agentDefaultModel } : {}),
    ...(modelControllerModule ? { modelController: modelControllerModule } : {}),
  } as unknown as DshHostServiceModules;
};

/**
 * 用服务自带的 Schemastery schema 补齐配置默认值
 *
 * @param ctor 服务构造函数
 * @param input 原始配置
 * @returns 补齐默认值后的配置
 */
function resolveServiceConfig(
  ctor: { Config?: (input: Record<string, unknown>) => object },
  input: Record<string, unknown>,
): Record<string, unknown> {
  if (typeof ctor.Config !== 'function') {
    return input;
  }
  try {
    return ctor.Config(input) as Record<string, unknown>;
  } catch (error) {
    aiLogger.warn(
      `[cordis] resolve service config failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return input;
  }
}

/**
 * 在根 Context 上提供官方宿主级服务 dshHomePath
 *
 * 官方 boot 的宿主级服务之一：行内 `!!js` 表达式（如
 * `dshHomePath('sessions')`）经 `with (ctx) eval` 求值时按服务键标识符
 * 解析到本实现，路径全部落在宿主数据目录下。
 *
 * @param ctx cordis 根 Context
 */
function provideDshHomePath(ctx: Context): void {
  reflectProvide(ctx, 'dshHomePath', (...segments: string[]) => path.join(resolveDataHome(), ...segments));
}


/**
 * 挂载官方能力服务（sessionProjections / systemPrompt 等）
 *
 * @param ctx cordis 根 Context
 * @param importer 服务导入器（缺省原生动态 import）
 * @param options 挂载选项（bundleRows 启用官方组合行驱动挂载）
 */
export async function mountDshHostServices(
  ctx: Context,
  importer: DshHostServiceImporter = defaultImporter,
  options: MountDshHostServicesOptions = {},
): Promise<void> {
  // info 官方 settings/行表达式依赖 profileContext：两种模式都先挂等价桥
  mountCordisProfileBridge(ctx);
  // info 官方宿主级服务 dshHomePath：行内 !!js 表达式依赖（求值在 Loader 侧）
  provideDshHomePath(ctx);
  if (options.bundleRows) {
    await mountDshHostServicesFromBundleRows(ctx, options.includeConfigPath);
    return;
  }
  const modules: DshHostServiceModules = await importer();
  // info Service 子类在构造时自行 ctx.provide，无需额外交付注册
  // info invariants 仅旧版本线提供：新版线已移除该服务，缺失时不挂载
  if (modules.invariants) {
    new (asServiceConstructor(modules.invariants.default))(ctx, undefined as never);
  }
  mountedHostServices.mountedProjectionRegistry = new modules.sessionProjection.default(ctx) as unknown as {
    registrations?: Map<string, unknown>;
  };
  mountedHostServices.mountedSystemPrompt = new modules.systemPrompt.default(
    ctx,
    { ...SYSTEM_PROMPT_CONFIG },
  ) as unknown as { assemble?: (context?: unknown) => Promise<unknown> };
  // info 文件系统与进程能力：官方本地后端，服务构造需要先按 schema 补齐默认配置
  if (modules.fsLocal) {
    new modules.fsLocal.default(ctx, resolveServiceConfig(modules.fsLocal.default, {}) as never);
  }
  if (modules.subprocessLocal) {
    new modules.subprocessLocal.default(ctx, undefined as never);
  }
  if (modules.jobsLocal) {
    new modules.jobsLocal.default(ctx, resolveServiceConfig(modules.jobsLocal.default, {}) as never);
    attachDshHostJobController(ctx);
  }
  // info shell 执行后端按平台选型：Windows 用 pwsh（系统无 bash），其他平台用 bash
  const isWindows = process.platform === 'win32';
  if (isWindows && modules.pwshLocal) {
    new modules.pwshLocal.default(
      ctx,
      resolveServiceConfig(modules.pwshLocal.default, {
        // info 必填项：工作目录取进程当前目录，PowerShell 可执行由系统 PATH 解析
        cwd: process.cwd(),
        pwshPath: 'powershell.exe',
      }) as never,
    );
  } else if (modules.bashLocal) {
    new modules.bashLocal.default(ctx, resolveServiceConfig(modules.bashLocal.default, {}) as never);
  }
  // info shell 环境变量注册表是插件形态（export apply），经 Loader 挂载以取得 fiber 归属
  // info 新版 cordis 的类型面不再声明 ctx.loader，运行时仍由 Loader 服务提供，故显式断言
  if (modules.shellEnv?.apply) {
    const loaderService = (ctx as unknown as {
      loader?: { create: (entry: unknown) => Promise<unknown> };
    }).loader;
    if (loaderService?.create) {
      await loaderService.create({
        name: '@deepseek-ai/dsh-shell-env',
        config: resolveServiceConfig(modules.shellEnv, { dshHome: process.cwd() }),
      });
    }
  }
  // info 语音模型服务：官方 harness `speechToText` 契约（prepare/snapshot），dsh 辅助窗 ASR 与 IDE dsh 引擎共用
  reflectProvide(ctx, 'speechToText', createDshSpeechService());
  // info 工具审批面：策略判定 + approval/request 瀑布 + 回落宿主审批卡
  reflectProvide(ctx, 'approval', createCordisApprovalService(ctx as unknown as CordisEventsContext));
  // info 用户提问面：入参校验 + user-questions/request 瀑布 + 回落宿主问答门
  reflectProvide(
    ctx,
    'userQuestions',
    createCordisUserQuestionService(ctx as unknown as CordisQuestionsContext),
  );
  // info 会话目录面：按会话登记目录 + working-directory/access 瀑布
  mountedHostServices.mountedWorkingDirectory = createCordisWorkingDirectoryService(
    ctx as unknown as CordisWorkingDirectoryContext,
  );
  reflectProvide(ctx, 'workingDirectory', mountedHostServices.mountedWorkingDirectory);
  // info 技能发现需要工作目录：新版 filesystem 提供者按 cwd 扫描项目技能根
  configureCordisSkillsWorkspaceDirectory(() => mountedHostServices.mountedWorkingDirectory?.defaultDirectory ?? process.cwd());
  // info HTTP 扩展点：插件注册精确路由 + 请求鉴别器（宿主 Express 承载）
  reflectProvide(ctx, 'connection', createCordisConnectionService());
  // info 会话存储：官方事件溯源实现（append-only 日志 + 内存存储），供插件读写会话历史
  if (modules.sessions) {
    new modules.sessions.default(ctx, undefined as never);
  }
  // info 模型适配器注册表：插件可 registerAdapter 挂自定义 provider 路由
  if (modules.llm) {
    new modules.llm.default(ctx, undefined as never);
    // info 模型目录实时权威读：注入读源 + 事件仅作聚合缓存失效信号（官方语义，无快照副本）
    setCordisLlmRuntimeSource(ctx);
    attachCordisLlmModelsWatcher(ctx);
    // info 会话模型生成桥（plm-* → ctx.llm.stream）：官方唯一生成入口注入
    setCordisLlmStreamSource(ctx);
  }
  // info 以下按实测依赖顺序挂载（探测结论见 scripts/cordis-mount-probe.ts）：
  // info 附件后端 → 凭据 → 设置 → 会话持久化 → 会话查询 → 用量计量
  // info → 压缩 → 结果裁剪 → 沙箱 → 授权 → 代码运行时 → LLM API 扩展 → 子代理
  // info 本地附件后端继承官方 AttachmentStore 并复用同名服务键（抽象基类不可直接构造）；
  // info 其配置必须给出数据根目录
  if (modules.attachmentLocal) {
    new modules.attachmentLocal.default(
      ctx,
      resolveServiceConfig(modules.attachmentLocal.default, {
        dshHome: process.cwd(),
      }) as never,
    );
  }
  // info 官方能力服务统一挂载：抽象接缝在类型层不可 `new`，运行时构造函数会注册服务键，
  // info 故统一走 asServiceConstructor 断言（各包实测可挂结论见 scripts/cordis-mount-probe.ts）
  // info profileContext/configEditor 等价桥已在函数入口统一挂载（settings 依赖它）
  // info 凭据本地文件实现优先（显式 path/dshHome）；未装 local 时回落抽象接缝
  if (modules.credentialsLocal) {
    const dataHome = resolveDataHome();
    new modules.credentialsLocal.default(
      ctx,
      resolveServiceConfig(modules.credentialsLocal.default, {
        path: path.join(dataHome, 'dsh-credentials', '.credentials.yaml'),
        dshHome: dataHome,
        watch: true,
      }) as never,
    );
  } else if (modules.credentials) {
    new (asServiceConstructor(modules.credentials.default))(ctx, undefined as never);
  }
  const optionalMounts = [
    modules.settings,
    modules.sessionPersistence,
    modules.sessionQuery,
    modules.tokenMeter,
    modules.compaction,
    modules.toolResultPruner,
    modules.sandbox,
    modules.authorization,
    modules.ptcRuntime,
    modules.deepseekLlmApiExtensions,
    modules.subagents,
  ];
  for (const module of optionalMounts) {
    if (!module) {
      continue;
    }
    new (asServiceConstructor(module.default))(ctx, undefined as never);
  }
  // info connector 家族：CLI 账户、上游技能与 MCP 管理器（官方包不在默认依赖树，装入后才挂载）
  // info 三者构造都需要按 schema 补齐配置默认值（依赖 subprocess / systemPrompt / skills / tools 已就绪）
  for (const connectorModule of [modules.cliAccounts, modules.upstreamSkills, modules.mcpManager]) {
    if (!connectorModule) {
      continue;
    }
    const ctor = asServiceConstructor(connectorModule.default);
    new ctor(ctx, resolveServiceConfig(ctor, {}) as never);
  }
  // info 插件 Web 服务器：host 必须为本机具体 IP，port 0 交由系统分配
  if (modules.webServer) {
    const ctor = asServiceConstructor(modules.webServer.default);
    const webServer = new ctor(ctx, resolveServiceConfig(ctor, { host: '127.0.0.1', port: 0 }) as never) as unknown as {
      exact?: Map<string, unknown>;
      prefixes?: Map<string, unknown>;
    };
    // info 鉴权面接线：官方 authorize bail 缺监听即全拒 503，插件路由必须放行回环
    attachCordisWebServerAuthorize(ctx);
    // info 路由表读取面：反代前缀动态化数据源（插件运行时注册即覆盖）
    setCordisWebServerRoutes(webServer);
    // info 端口就绪后记录 origin：nodeServer 反代把页面 origin 的插件路由转到 webServer
    void settleCordisWebServerOrigin(ctx);
  }
  // info 代理默认模型：必填项暂给中性默认值（宿主模型体系深度接线为后续技术债）
  if (modules.agentDefaultModel) {
    const ctor = asServiceConstructor(modules.agentDefaultModel.default);
    new ctor(
      ctx,
      resolveServiceConfig(ctor, {
        provider: 'deepseek',
        model: 'deepseek-chat',
      }) as never,
    );
  }
  // info 官方模型目录控制器：catalog/initializeDefaultModel 消费 llm registry 与 agentDefaultModel
  if (modules.modelController) {
    const ctor = asServiceConstructor(modules.modelController.default);
    new ctor(ctx, resolveServiceConfig(ctor, {}) as never);
  }
  // info 子代理传输提供者：官方以插件形态向 ctx.subagents 注册（缺省 fork 继承上下文）
  // info 缺它时 tool-subagent 的 `provider` 配置永远解析不到，工具不会注册
  for (const rawProvider of [modules.subagentSpawn, modules.subagentFork]) {
    const providerModule = asPluginFunctionModule(rawProvider);
    if (!providerModule) {
      continue;
    }
    providerModule.apply(ctx, resolveServiceConfig(providerModule, {}) as never);
  }
  // info agent 注册表与目标服务：官方实现类可直接实例化（goals 依赖 agents 与投影就绪）
  if (modules.agents) {
    new modules.agents.default(ctx, undefined as never);
  }
  if (modules.goals) {
    new modules.goals.default(ctx, resolveServiceConfig(modules.goals.default, {}) as never);
  }
  // info 登记实际提供的服务键：插件面板与诊断据此判断「缺哪个服务」
  setProvidedServiceKeys(collectProvidedServiceKeys(modules, isWindows));
  aiLogger.info(`[cordis] host services mounted (${HOST_SERVICE_PACKAGES.join(', ')})`);
}

/** 共享宿主 Peer（官方 PeerScope 最小等价：回环匿名放行时的鉴权身份） */
interface CordisHostPeerScope {
  /** Peer 标识（静态宿主身份） */
  readonly id: string;
  /** 连接生命周期注册面（宿主共享根 Context） */
  readonly ctx: Context;
  /** 调用者身份（宿主本身） */
  readonly principal: { readonly kind: 'owner' };
  /** Peer 生命周期信号（runtime 关闭即中止） */
  readonly signal: AbortSignal;
  /** 是否允许转发事件流（本机页面口径恒 answer） */
  readonly interactions: 'answer';
  /** 生命周期回收（共享 Peer 随 runtime 统一回收，无独立回收） */
  dispose: () => Promise<void>;
}

/**
 * 接线官方 webServer 鉴权面（authorize bail 事件）
 *
 * 官方语义：webServer 对每个请求做 `webserver/authorize` bail 裁决，监听器缺席时
 * 一切请求 deny 503（fail-closed，"authentication unavailable"）。本宿主口径与
 * connection 服务一致：IDE 本机回环服务，放行回环来源的匿名访问（共享一个宿主
 * Peer 身份），非回环请求不裁决、回落默认拒绝。
 *
 * @param ctx cordis 根 Context（webServer 已挂载）
 */
function attachCordisWebServerAuthorize(ctx: Context): void {
  const eventsCtx = ctx as unknown as {
    on: (
      event: string,
      listener: (request: unknown, policy: unknown) => unknown,
    ) => () => void;
    effect: (callback: () => () => void, name?: string) => unknown;
  };
  if (typeof eventsCtx.on !== 'function' || typeof eventsCtx.effect !== 'function') {
    aiLogger.warn('[cordis] webServer 鉴权接线跳过：ctx 事件面不可用（插件路由将 503）');
    return;
  }
  const runtimeAbort = new AbortController();
  const peer: CordisHostPeerScope = {
    id: 'yuna-host-loopback',
    ctx,
    principal: { kind: 'owner' },
    signal: runtimeAbort.signal,
    interactions: 'answer',
    dispose: async () => undefined,
  };
  // info Peer 生命周期绑定 runtime：dispose 即中止 signal（官方 Peer 随连接回收语义）
  eventsCtx.effect(
    () => () => {
      runtimeAbort.abort(new Error('cordis runtime disposed'));
    },
    'cordis: webserver loopback peer',
  );
  eventsCtx.on('webserver/authorize', (request) => {
    const socket = (request as { socket?: { remoteAddress?: string } }).socket;
    const remote = socket?.remoteAddress ?? '';
    if (remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1') {
      return { kind: 'allow' as const, peer };
    }
    // info 非回环请求不裁决：返回 undefined 回落默认 deny 503（官方 fail-closed）
    return undefined;
  });
}

/**
 * bundle 行驱动模式：官方组合行 + 组合外行挂载（官方 boot 语义的宿主等价）
 *
 * 顺序保持一致官方依赖面：
 *   1. 组合外前置行（fs/shell 本地后端）——官方 base 行（如 shell-env）依赖 shell 能力
 *   2. 官方组合行（dsh-base patch + 宿主 overlay）
 *   3. 组合外后置行（webserver / directory-picker-auto / workspace / file-upload /
 *      session-controller / workspace-controller / mcp-manager——官方 web 层才有的行）
 *   4. 宿主自研适配器（官方行 overlay 禁用的服务键由宿主实现提供）
 *
 * @param ctx cordis 根 Context（须已挂 Loader；profileContext/dshHomePath 已由入口提供）
 */
async function mountDshHostServicesFromBundleRows(
  ctx: Context,
  includeConfigPath?: string,
): Promise<void> {
  const isWindows = process.platform === 'win32';
  // info 官方 jobs-local 行负责提供 ctx.jobs；不再在此抢占同一服务键
  reflectProvide(ctx, 'approval', createCordisApprovalService(ctx as unknown as CordisEventsContext));
  reflectProvide(
    ctx,
    'userQuestions',
    createCordisUserQuestionService(ctx as unknown as CordisQuestionsContext),
  );
  mountedHostServices.mountedWorkingDirectory = createCordisWorkingDirectoryService(
    ctx as unknown as CordisWorkingDirectoryContext,
  );
  reflectProvide(ctx, 'workingDirectory', mountedHostServices.mountedWorkingDirectory);
  // info 技能发现需要工作目录：新版 filesystem 提供者按 cwd 扫描项目技能根
  configureCordisSkillsWorkspaceDirectory(() => mountedHostServices.mountedWorkingDirectory?.defaultDirectory ?? process.cwd());
  reflectProvide(ctx, 'connection', createCordisConnectionService());
  // info 语音模型服务：官方 harness `speechToText` 契约（prepare/snapshot），dsh 辅助窗 ASR 与 IDE dsh 引擎共用
  reflectProvide(ctx, 'speechToText', createDshSpeechService());
  const preRows: CordisBundlePatchRow[] = [
    // info 文件系统服务由官方 fs-sandbox 行提供（沙箱策略约束写路径，与 PTC 程序运行时共用策略）；
    //      不再直挂 fs-local，避免与 fs-sandbox 争用 fs 服务键
    // info shell 执行后端按平台选型（Windows 用 pwsh）：官方 base 行未覆盖
    isWindows
      ? { id: 'shell-local', name: '@deepseek-ai/dsh-pwsh-local', config: { cwd: process.cwd(), pwshPath: 'powershell.exe' } }
      : { id: 'shell-local', name: '@deepseek-ai/dsh-bash-local', config: {} },
  ];
  // info 共享纹理宿主服务与帧转发接收器路径：必须早于官方组合行，供 frame-forwarding 行注入占用
  await mountSharedTextureHostServices(ctx);
  const postRows: CordisBundlePatchRow[] = [
    // info 插件 Web 服务器：官方 web bundle 层的行；host 127.0.0.1 / port 0 系统分配
    { id: 'webserver', name: '@deepseek-ai/dsh-host-webserver', config: { host: '127.0.0.1', port: 0 } },
    // info 目录选择器后端：必须早于 workspace-controller 行并最终激活（提供 directoryPicker 服务）
    { id: 'directory-picker-auto', name: '@deepseek-ai/dsh-host-directory-picker-auto', config: {} },
    // info 工作区注册表（官方 dsh-workspace 默认导出）
    { id: 'workspace', name: '@deepseek-ai/dsh-workspace', config: {} },
    // info 文件上传服务（构造期依赖宿主 commands/connection 适配面）
    { id: 'file-upload', name: '@deepseek-ai/dsh-client-file-upload', config: {} },
    // info 官方 Remote 装配面（Host 事件转发源 + 客户端全部 Remote contributions 的 $mount 装配）：
    //      缺失它时渲染层 remote.session / remote.workspace 等命名空间一直未挂载，官方会话客户端控制流直接失败
    { id: 'api-remotes', name: '@deepseek-ai/dsh-api-remotes' },
    // info 会话控制器（提供 sessionController 服务；依赖 preset 注册表/agents/workspaceRegistry 等）
    { id: 'session-controller', name: '@deepseek-ai/dsh-api-session-controller', config: {} },
    // info 工作区控制器（提供 workspaceController 服务；依赖 directoryPicker/workspaceRegistry）
    { id: 'workspace-controller', name: '@deepseek-ai/dsh-api-workspace-controller', config: {} },
    // info 代理默认模型：官方 base 行承载（loader 挂载带 activation record，saveSelection 可持久化；
    //      IDE 默认模型由 cordisLlmPiAiBridge 投影写入）
    // info MCP 服务器管理器：官方 web 层带 inject [credentials]；依赖缺席时行保持等待（不挂住装载队列）
    { id: 'mcp-manager', name: '@deepseek-ai/dsh-mcp-manager' },
    // info 官方模型目录控制器（modelController）：catalog 消费 llm registry（IDE 内部模型）与 agentDefaultModel
    { id: 'model-controller', name: '@deepseek-ai/dsh-api-settings-controller', config: {} },
  ];
  // info 宿主完整行：pre（shell 后端）+ 官方 base/overlay + post（web 层扩展）
  const hostRows: CordisBundlePatchRow[] = [...preRows, ...composeBundleRows(), ...postRows];
  let hostMode: 'include' | 'legacy' = 'legacy';
  if (includeConfigPath) {
    const mounted = await mountHostRows(ctx, hostRows, includeConfigPath);
    hostMode = mounted.mode;
  }
  if (hostMode === 'legacy') {
    // info 回滚口：官方 ESM 或配置文件不可用时保持旧直挂路径
    await mountBundleRows(ctx, preRows, { quietPending: true });
    await mountBundleRows(ctx, composeBundleRows());
    await mountBundleRows(ctx, postRows);
  }
  // info 官方 jobs 行已挂载，挂接宿主全局控制器供内置进程任务统一进入注册表
  attachDshHostJobController(ctx);

  // info 官方 tools 服务缺席（包加载失败/行未激活）时回落宿主旧式 tools 适配器，保证插件工具注册链路可用
  if (!hasCordisToolsService(ctx)) {
    aiLogger.warn('[cordis] 官方 tools 服务未提供，回落宿主旧式 tools 适配器');
    provideLegacyCordisToolsService(ctx);
  }

  // info 宿主自研适配器：jobs/approval/userQuestions/workingDirectory/connection
  // info 已在组合行挂载前统一提供（见函数入口），此处不再重复 provide

  // info 键级接线：官方行挂载完成后按服务键取实例（不再依赖包名硬编码）
  const contextWithGet = ctx as unknown as {
    get?: (name: string) => unknown;
    llm?: unknown;
  };
  const llmService = typeof contextWithGet.get === 'function'
    ? contextWithGet.get('llm')
    : contextWithGet.llm;
  if (llmService) {
    // info 模型目录实时权威读：注入读源 + 事件仅作聚合缓存失效信号（官方语义，无快照副本）
    setCordisLlmRuntimeSource(ctx);
    attachCordisLlmModelsWatcher(ctx);
    // info 会话模型生成桥（plm-* → ctx.llm.stream）：官方行挂载路径同样注入（幂等）
    setCordisLlmStreamSource(ctx);
  }
  const webServer = (ctx as unknown as { webServer?: { exact?: Map<string, unknown>; prefixes?: Map<string, unknown> } }).webServer;
  if (webServer) {
    // info 鉴权面接线：官方 authorize bail 缺监听即全拒 503，插件路由必须放行回环
    attachCordisWebServerAuthorize(ctx);
    // info 路由表读取面：反代前缀动态化数据源（插件运行时注册即覆盖）
    setCordisWebServerRoutes(webServer);
    // info 接线留痕：反代前缀来自本表，为空意味着插件 HTTP 路由全部 404（排障第一现场）
    aiLogger.info(
      `[cordis] webServer 路由表已接线（exact=${webServer.exact?.size ?? 0}, prefixes=${webServer.prefixes?.size ?? 0}）`,
    );
    // info 端口就绪后记录 origin：nodeServer 反代把页面 origin 的插件路由转到 webServer
    void settleCordisWebServerOrigin(ctx);
  } else {
    aiLogger.warn(
      '[cordis] ctx.webServer 缺失：插件 HTTP 路由反代前缀为空，插件面板请求将 404',
    );
  }
  // info 插件注册的系统提示词段与会话投影：行驱动后从 ctx 取官方服务实例
  mountedHostServices.mountedSystemPrompt = (ctx as unknown as { systemPrompt?: { assemble?: (context?: unknown) => Promise<unknown> } }).systemPrompt;
  mountedHostServices.mountedProjectionRegistry = (ctx as unknown as { sessionProjections?: { registrations?: Map<string, unknown> } }).sessionProjections;

  // info 服务键登记：bundle 模式下按目录词表对 ctx 动态探测（不再依赖 import 清单）
  setProvidedServiceKeys(collectBundleProvidedServiceKeys(ctx));
  // info Typert Remote 注册面兼容归一（生态插件按新版 codec 形态编译，见辅助函数注释）
  ensureTypertCodecCompat(ctx);
  // info 设置命名空间句柄兼容（插件按新版 `settings.register` 写法编译）
  ensureSettingsRegisterCompat(ctx);
  // info ui-theme 行初值同步：IDE 配色模式写入 settings 文档（dsh-orb watchAppearance 消费）
  await syncInitialUiThemeProjection();
  aiLogger.info(
    `[cordis] host services mounted from bundle rows (mode=${hostMode}, rows=${hostRows.length})`,
  );
}

/**
 * ui-theme 行初值同步：读 IDE 设置 ui.colorMode 写入 ui-theme 行（fire-and-forget 失败静默）
 *
 */
async function syncInitialUiThemeProjection(): Promise<void> {
  try {
    const { readIdeUiColorMode } = await import('./cordisUiThemeSource');
    const { projectIdeColorModeToUiTheme } = await import('./cordisUiThemeProjection');
    await projectIdeColorModeToUiTheme(readIdeUiColorMode());
  } catch (error) {
    // info 投影缺席不阻断挂载主流程（行未挂载/jest 环境属常态）
    aiLogger.warn(
      `[cordis] ui-theme 初值同步失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 归一 strict codec：缺 create() 工厂时按 schema 合成（返回同一 schema）
 *
 * 已发布 typert 协议（0.2.3-alpha.x）要求 strict codec 必须带 `create()`；
 * 生态插件（如 dsh-marketplace 0.1.3）按主干未发布形态只带 `schema`
 * （标准 schema，`parse` 恒等）。这里做等价归一：校验通过、解析语义不变。
 *
 * @param codec 描述符中的 codec
 * @returns 归一后的 codec（无需改动时原样返回）
 */
function normalizeTypertStrictCodec(codec: unknown): unknown {
  if (!codec || typeof codec !== 'object') {
    return codec;
  }
  const record = codec as Record<string, unknown>;
  if (record.mode === 'src-json' || typeof record.create === 'function' || !('schema' in record)) {
    return codec;
  }
  return { ...record, create: () => record.schema };
}

/**
 * 归一一条 Remote 描述符里全部 codec 位置
 *
 * @param descriptor Remote 描述符
 * @returns 归一后的描述符（无 codec 需改动时原样返回）
 */
function normalizeTypertDescriptor(descriptor: unknown): unknown {
  if (!descriptor || typeof descriptor !== 'object') {
    return descriptor;
  }
  const record = descriptor as Record<string, unknown>;
  const parameters = Array.isArray(record.parameters)
    ? record.parameters.map((parameter) =>
        parameter && typeof parameter === 'object'
          ? { ...(parameter as Record<string, unknown>), codec: normalizeTypertStrictCodec((parameter as Record<string, unknown>).codec) }
          : parameter,
      )
    : record.parameters;
  const uplink = record.uplink && typeof record.uplink === 'object'
    ? { ...(record.uplink as Record<string, unknown>), codec: normalizeTypertStrictCodec((record.uplink as Record<string, unknown>).codec) }
    : record.uplink;
  const invocation = record.invocation && typeof record.invocation === 'object'
    ? {
        ...(record.invocation as Record<string, unknown>),
        codec: normalizeTypertStrictCodec((record.invocation as Record<string, unknown>).codec),
      }
    : record.invocation;
  return {
    ...record,
    parameters,
    uplink,
    invocation,
    result: normalizeTypertStrictCodec(record.result),
  };
}

/**
 * 归一 typert 注册入参（两种官方形态：单条 Remote 描述符 / 包级注册对象）
 *
 * 包级注册形态（`{ package, face, schemas, model, invocations }`）是生态插件
 * 常用的手写注册面，codec 兼容归一必须下沉到 invocations 内层才生效。
 *
 * @param input 注册入参
 * @returns 归一后的入参（无需改动时原样返回）
 */
function normalizeTypertRegistration(input: unknown): unknown {
  if (!input || typeof input !== 'object') {
    return input;
  }
  const record = input as Record<string, unknown>;
  if (Array.isArray(record.invocations)) {
    return {
      ...record,
      invocations: record.invocations.map((invocation) => normalizeTypertDescriptor(invocation)),
    };
  }
  return normalizeTypertDescriptor(record);
}

/**
 * 兼容 settings.register：官方新增的「命名空间设置句柄」API（已发布版本尚未提供）
 *
 * 生态插件（如 dsh-at-file）按新版写法：
 *   const settings = ctx.settings.register(ns, Schema, { applies: 'live' })
 *   settings.get() / await settings.update(patch)
 * 已发布的 dsh-settings（0.2.3-alpha.x）只有 configure/describe/update/replace/write。
 *
 * 宿主按官方句柄语义补一层等价实现：按命名空间落盘 JSON、按插件 Schema 校验与补默认值，
 * 写入后通知同命名空间订阅者（`applies: 'live'` 即热生效）。
 *
 * @param ctx 根 Context（须已挂载官方 settings 行）
 */
export function ensureSettingsRegisterCompat(ctx: Context): void {
  const settings = (ctx as unknown as { settings?: Record<string, unknown> }).settings;
  if (!settings) {
    aiLogger.warn('[cordis] ctx.settings 缺失：插件 settings.register 不可用');
    return;
  }
  const marker = '__yunaSettingsRegisterCompat';
  if (settings[marker] === true || typeof settings.register === 'function') {
    return;
  }
  settings.register = (namespace: unknown, schema: unknown): unknown => {
    const ns = typeof namespace === 'string' ? namespace : String(namespace);
    const file = path.join(resolveDataHome(), 'plugin-settings', `${ns}.json`);
    /** watch 订阅者（官方语义：值变更时逐个通知） */
    const watchers = new Set<(value: unknown) => unknown>();
    /** 文档修订号（官方 revision 语义：每次值变更递增） */
    let settingsRevisionCounter = 0;
    let values: Record<string, unknown>;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
      const parsedRaw =
        raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
      // info 先剔除历史脏值（volatile 活引用曾被序列化成 `{}`）：脏键按未设置处理，回落默认值，
      //      否则该命名空间每次解析都失败、句柄永久停在旧值
      values =
        typeof schema === 'function'
          ? sanitizePersistedConfig(
            schema as Parameters<typeof sanitizePersistedConfig>[0],
            parsedRaw,
          )
          : parsedRaw;
    } catch {
      values = {};
    }
    const parse = (candidate: Record<string, unknown>): Record<string, unknown> => {
      if (typeof schema !== 'function') {
        return candidate;
      }
      try {
        const parsed = (schema as (value: unknown) => unknown)(candidate);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : candidate;
      } catch {
        // info 校验失败按未归一值返回：更新入口先行校验，非法值不会落盘
        return candidate;
      }
    };
    return {
      get: () => parse({ ...values }),
      update: async (patch: Record<string, unknown>): Promise<Record<string, unknown>> => {
        const next = { ...values, ...patch };
        // info 先校验：Schema 抛错即拒绝写入（与官方 update 一致）
        if (typeof schema === 'function') {
          (schema as (value: unknown) => unknown)(next);
        }
        // info 校验过程会把 volatile 字段原型化成活引用：持有与落盘前必须展开成普通值，
        //      否则 JSON.stringify 把函数属性丢掉写成 `{}`，下次读取开关恒为默认
        const sanitized = unwrapVolatileConfig(next) as Record<string, unknown>;
        const previous = values;
        values = sanitized;
        try {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, JSON.stringify(values, null, 2), 'utf8');
        } catch (error) {
          aiLogger.warn(
            `[cordis] settings 命名空间 "${ns}" 落盘失败: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
        // info 官方语义：值变更后通知 watch 订阅者（监听器异常吞掉，不影响其余订阅者）
        if (next !== previous) {
          // info 官方语义：文档变更广播 `settings/document-updated` `(namespace, revision)`（revision 按更新计数派生）
          settingsRevisionCounter += 1;
          emitCordisSettingsDocumentUpdated(ns, settingsRevisionCounter);
          for (const listener of [...watchers]) {
            try {
              const returned = listener(parse({ ...values }));
              if (returned && typeof (returned as Promise<unknown>).then === 'function') {
                (returned as Promise<unknown>).catch(() => undefined);
              }
            } catch (error) {
              aiLogger.warn(
                `[cordis] settings 命名空间 "${ns}" watch 监听器失败: ${
                  error instanceof Error ? error.message : String(error)
                }`,
              );
            }
          }
        }
        return parse({ ...values });
      },
      // info 官方语义：注册 watch 回调，返回取消订阅函数；登记的 namespace 变更时收到新值
      watch: (listener: unknown): (() => void) => {
        if (typeof listener !== 'function') {
          return () => undefined;
        }
        watchers.add(listener as (value: unknown) => unknown);
        return () => {
          watchers.delete(listener as (value: unknown) => unknown);
        };
      },
    };
  };
  settings[marker] = true;
  aiLogger.info('[cordis] settings.register 兼容句柄已接线');
}

/**
 * 接线 typert 服务边界的 codec 兼容归一（幂等）
 *
 * @param ctx 根 Context（须已挂载官方 typert 行）
 */
export function ensureTypertCodecCompat(ctx: Context): void {
  const typert = (ctx as unknown as { typert?: Record<string, unknown> }).typert;
  if (!typert || typeof typert.register !== 'function') {
    aiLogger.warn('[cordis] ctx.typert 缺失：Typert Remote 注册面不可用（插件 typert 调用将失败）');
    return;
  }
  const marker = '__yunaTypertCodecCompat';
  if (typert[marker] === true) {
    return;
  }
  const original = typert.register as (this: unknown, descriptor: unknown) => unknown;
  // info 必须透传动态 this：cordis traceable 代理以调用方上下文遮蔽服务方法的 this.ctx
  typert.register = function (this: unknown, descriptor: unknown): unknown {
    const result = original.call(this, normalizeTypertRegistration(descriptor));
    invalidateDshTypertFastPath();
    return result;
  };
  typert[marker] = true;
  aiLogger.info('[cordis] typert strict codec 兼容归一已接线');
}

/**
 * bundle 模式下汇总实际提供的服务键（目录词表 + 宿主适配器键，按 ctx 动态探测）
 *
 * @param ctx cordis 根 Context
 * @returns 服务键集合
 */
function collectBundleProvidedServiceKeys(ctx: Context): string[] {
  // info commands 在 bundle 模式由官方 CommandRuntime 行提供，非固定键；按 ctx 实际探测
  const fixedKeys = [
    'skills',
    'jobs',
    'approval',
    'userQuestions',
    'workingDirectory',
    'connection',
    'logger',
    'loader',
    'timer',
    'dshHomePath',
    'sharedTexture',
    'desktopFrameReceiver',
  ];
  const probeTarget = ctx as unknown as Record<string, unknown>;
  const probed = listCatalogServiceKeys().filter((key) => probeTarget[key] !== undefined);
  const keys = [...new Set([...fixedKeys, ...probed])];
  if (hasCordisToolsService(ctx)) {
    keys.unshift('tools');
  }
  if (probeTarget['commands'] !== undefined) {
    keys.unshift('commands');
  }
  return keys;
}

/**
 * 汇总本次实际提供的服务键
 *
 * @param modules 已导入的服务模块
 * @param isWindows 是否 Windows 平台
 * @returns 服务键集合
 */
function collectProvidedServiceKeys(modules: DshHostServiceModules, isWindows: boolean): string[] {
  const keys = [
    'tools',
    'commands',
    'skills',
    'sessionProjections',
    'systemPrompt',
    'jobs',
    'approval',
    'userQuestions',
    'workingDirectory',
    'connection',
    'logger',
    'loader',
    'timer',
  ];
  if (modules.fsLocal) {
    keys.push('fs');
  }
  if (modules.subprocessLocal) {
    keys.push('subprocess');
  }
  if (isWindows ? modules.pwshLocal : modules.bashLocal) {
    keys.push('shell');
  }
  if (modules.shellEnv) {
    keys.push('shellEnv');
  }
  if (modules.agents) {
    keys.push('agents');
  }
  if (modules.sessions) {
    keys.push('sessions');
  }
  if (modules.llm) {
    keys.push('llm');
  }
  // info 以下键按实测可挂载结果登记（探测脚本 scripts/cordis-mount-probe.ts）
  const optionalKeys: Array<[keyof DshHostServiceModules, string]> = [
    ['subagents', 'subagents'],
    ['attachmentLocal', 'attachments'],
    ['credentials', 'credentials'],
    ['settings', 'settings'],
    ['sessionPersistence', 'sessionPersistence'],
    ['sessionQuery', 'sessionQuery'],
    ['tokenMeter', 'tokenMeter'],
    ['compaction', 'compaction'],
    ['toolResultPruner', 'toolResultPruner'],
    ['sandbox', 'sandbox'],
    ['authorization', 'authorization'],
    ['deepseekLlmApiExtensions', 'deepseekLlmApiExtensions'],
    ['cliAccounts', 'cliAccounts'],
    ['upstreamSkills', 'upstreamSkills'],
    ['mcpManager', 'mcpManager'],
    ['modelController', 'modelController'],
  ];
  for (const [moduleKey, serviceKey] of optionalKeys) {
    if (modules[moduleKey]) {
      keys.push(serviceKey);
    }
  }
  if (modules.goals) {
    keys.push('goals');
  }
  if (modules.webServer) {
    keys.push('webServer');
  }
  if (modules.agentDefaultModel) {
    keys.push('agentDefaultModel');
  }
  // info PTC 代码运行时（服务键 ptcRuntime）
  if (modules.ptcRuntime) {
    keys.push('ptcRuntime');
  }
  return keys;
}

/**
 * 在根 Context 上提供（或覆盖）一个服务
 *
 * @param ctx cordis 根 Context
 * @param name 服务名
 * @param value 服务实现
 */
function reflectProvide(ctx: Context, name: string, value: unknown): void {
  const provide = (ctx as unknown as { provide?: (key: string, service: unknown) => unknown }).provide;
  if (typeof provide !== 'function') {
    throw new Error('cordis context does not expose provide()');
  }
  provide.call(ctx, name, value);
}

/**
 * 读取当前插件已注册的投影键（诊断与验收用）
 *
 * @returns 投影键列表；服务未挂载时为空
 */
export function listSessionProjectionKeys(): string[] {
  const registrations = mountedHostServices.mountedProjectionRegistry?.registrations;
  return registrations ? [...registrations.keys()] : [];
}

/**
 * 读取插件注册的系统提示词段文本（供宿主提示词装配并入）
 *
 * 只取插件贡献的段落：宿主的身份、人格与运行时上下文由 IDE 自有体系提供，
 * 因此服务以「不注入内建身份段」配置构造，装配结果里只有插件注册的段落。
 *
 * 官方语义补齐：`system-prompt/assemble` 是 waterfall（插件监听器可改写 assembly）。
 * 官方服务内部已对根级监听器派发；这里再把结果转发给 agent 作用域监听器
 * （插件经 `agent.ctx.on('system-prompt/assemble', ...)` 注册，如 mnemon 的
 * 记忆视图引导），按当前会话门面过滤，改写后的 sections 反映回宿主消费结果。
 *
 * @param threadId 会话线程 id（显式指定时按其代理门面作用域装配；缺省读当前会话作用域）
 * @returns 段落文本数组（按 order 升序）；服务未挂载或装配失败时为空
 */
export async function readPluginPromptSections(
  threadId?: string | null,
): Promise<string[]> {
  const service = mountedHostServices.mountedSystemPrompt;
  if (!service?.assemble) {
    return [];
  }
  try {
    // info agent 作用域段（如 CUA 指引）需要按当前会话门面作用域装配
    const effectiveThreadId = threadId ?? currentDshSessionThreadId();
    const scopeFacade = effectiveThreadId
      ? getDshAgentFacade(effectiveThreadId, null)
      : undefined;
    const assembly = (await service.assemble(
      scopeFacade ? { scope: scopeFacade } : undefined,
    )) as {
      sections?: Array<{ name?: string; text?: string; order?: number }>;
      contexts?: unknown[];
      variables?: unknown;
    };
    // info agent 作用域监听器转发：当前会话门面匹配的监听器可改写 sections
    if (effectiveThreadId && hasAgentScopedListeners('system-prompt/assemble')) {
      const facade = scopeFacade ?? getDshAgentFacade(effectiveThreadId, null);
      const payload = { ...assembly, context: { agent: facade } };
      for (const entry of readAgentScopedListeners('system-prompt/assemble')) {
        if (entry.facade !== facade) {
          continue;
        }
        try {
          const returned = entry.listener(payload, payload.context, async () => payload);
          const awaited =
            returned && typeof (returned as Promise<unknown>).then === 'function'
              ? await returned
              : returned;
          if (awaited && typeof awaited === 'object' && Array.isArray((awaited as { sections?: unknown }).sections)) {
            payload.sections = (awaited as { sections: Array<{ name?: string; text?: string }> }).sections;
          }
        } catch (error) {
          aiLogger.warn(
            `[cordis] system-prompt/assemble agent listener failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      assembly.sections = payload.sections;
    }
    const sections = Array.isArray(assembly.sections) ? assembly.sections : [];
    return sections
      .map((section) => (typeof section.text === 'string' ? section.text.trim() : ''))
      .filter((text) => text.length > 0);
  } catch (error) {
    aiLogger.warn(
      `[cordis] assemble plugin prompt sections failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return [];
  }
}

/**
 * 清空已挂载服务引用（运行时关闭时调用）
 */
export function resetDshHostServices(): void {
  mountedHostServices.mountedProjectionRegistry = undefined;
  mountedHostServices.mountedSystemPrompt = undefined;
  mountedHostServices.mountedWorkingDirectory = undefined;
  resetCordisLlmRuntimeSource();
  resetCordisLlmStreamSource();
  resetCordisWebServerRoutes();
  resetCordisSkillsWorkspaceDirectory();
  resetCordisApprovalResolver();
  resetCordisUserQuestionAnswerer();
  resetCordisSessionDirectoryResolver();
  resetCordisConnection();
  resetServiceCatalog();
}
