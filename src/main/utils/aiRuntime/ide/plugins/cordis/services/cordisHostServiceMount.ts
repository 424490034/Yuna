/**
 * cordisHostServiceMount — 把官方能力服务挂到 cordis 根 Context。
 *
 * 背景：DSH 生态插件的 `inject` 高频依赖 invariants / sessionProjections / systemPrompt
 * 三个能力服务（实测统计分别 397 / 35 / 33 次），缺少任一都只会让插件 fiber 停在非激活态。
 * 本模块直接实例化官方服务实现，使插件无需改写即可在 IDE 内激活。
 *
 * 约束：
 *   - 服务实现来自官方公开包，本仓不复制其内部逻辑
 *   - 官方包为纯 ESM，缺省用动态 import 加载；jest 沙箱由调用方注入导入器
 */
import type { Context } from '@deepseek-ai/cordis';

import { aiLogger } from '../../../../../logger';
import type { DshHostServiceImporter, DshHostServiceModules } from '../cordisRuntime.types';
import { asPluginFunctionModule, asServiceConstructor } from '../cordisRuntime.types';
import { createCordisJobsRegistry } from './cordisJobsService';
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
import { resetServiceCatalog, setProvidedServiceKeys } from '../cordisServiceCatalog';

/** 官方服务包名（挂载结果按此记录，便于诊断） */
const HOST_SERVICE_PACKAGES = [
  '@deepseek-ai/dsh-invariants',
  '@deepseek-ai/dsh-session-projection',
  '@deepseek-ai/dsh-system-prompt',
  '@deepseek-ai/dsh-fs-local',
  '@deepseek-ai/dsh-subprocess-local',
  '@deepseek-ai/dsh-bash-local',
  '@deepseek-ai/dsh-pwsh-local',
  '@deepseek-ai/dsh-shell-env',
  '@deepseek-ai/dsh-agent',
  '@deepseek-ai/dsh-goal',
  '@deepseek-ai/dsh-session',
] as const;

/** 已挂载的投影注册表实例（诊断读取投影键用） */
let mountedProjectionRegistry: { registrations?: Map<string, unknown> } | undefined;

/** 已挂载的系统提示词服务实例（插件段读取用） */
let mountedSystemPrompt: { assemble?: (context?: unknown) => Promise<unknown> } | undefined;

/** 已挂载的会话目录服务实例（宿主工作区根接线用） */
let mountedWorkingDirectory: CordisWorkingDirectoryService | undefined;

/** 服务构造配置：不注入内建身份段与运行时快照段（IDE 自有身份与上下文体系） */
const SYSTEM_PROMPT_CONFIG = {
  includeHarnessIdentity: false,
  includeRuntimeContext: false,
} as const;

/** 缺省导入器：原生动态 import（纯 ESM 官方包） */
const defaultImporter: DshHostServiceImporter = async () => {
  // info connector 家族包不在默认依赖树：按可选导入，缺失时回落 undefined 而不阻断其余服务
  const optionalImport = async (specifier: string): Promise<{ default: unknown } | undefined> => {
    try {
      return (await import(/* @vite-ignore */ specifier)) as { default: unknown };
    } catch {
      return undefined;
    }
  };
  const [
    invariants,
    sessionProjection,
    systemPrompt,
    fsLocal,
    subprocessLocal,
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
    codeRuntime,
    deepseekLlmApiExtensions,
    cliAccounts,
    upstreamSkills,
  ] = await Promise.all([
    import('@deepseek-ai/dsh-invariants'),
    import('@deepseek-ai/dsh-session-projection'),
    import('@deepseek-ai/dsh-system-prompt'),
    import('@deepseek-ai/dsh-fs-local'),
    import('@deepseek-ai/dsh-subprocess-local'),
    import('@deepseek-ai/dsh-bash-local'),
    import('@deepseek-ai/dsh-pwsh-local'),
    import('@deepseek-ai/dsh-shell-env'),
    import('@deepseek-ai/dsh-agent'),
    import('@deepseek-ai/dsh-goal'),
    import('@deepseek-ai/dsh-session'),
    import('@deepseek-ai/dsh-llm'),
    import('@deepseek-ai/dsh-subagent'),
    import('@deepseek-ai/dsh-subagent-spawn-in-process'),
    import('@deepseek-ai/dsh-subagent-fork-in-process'),
    import('@deepseek-ai/dsh-attachment-local'),
    import('@deepseek-ai/dsh-credentials'),
    import('@deepseek-ai/dsh-settings'),
    import('@deepseek-ai/dsh-session-persistence'),
    import('@deepseek-ai/dsh-session-query'),
    import('@deepseek-ai/dsh-token-meter'),
    import('@deepseek-ai/dsh-compaction'),
    import('@deepseek-ai/dsh-compaction-tool-result-pruner'),
    import('@deepseek-ai/dsh-sandbox'),
    import('@deepseek-ai/dsh-authorization'),
    import('@deepseek-ai/dsh-code-runtime'),
    import('@deepseek-ai/dsh-deepseek-llm-api-extensions'),
    optionalImport('@deepseek-ai/dsh-cli-account'),
    optionalImport('@deepseek-ai/dsh-upstream-skills'),
  ]);
  return {
    invariants,
    sessionProjection,
    systemPrompt,
    fsLocal,
    subprocessLocal,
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
    codeRuntime,
    deepseekLlmApiExtensions,
    ...(cliAccounts ? { cliAccounts } : {}),
    ...(upstreamSkills ? { upstreamSkills } : {}),
  };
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
 * 挂载官方能力服务（invariants / sessionProjections / systemPrompt）
 *
 * @param ctx cordis 根 Context
 * @param importer 服务导入器（缺省原生动态 import）
 */
export async function mountDshHostServices(
  ctx: Context,
  importer: DshHostServiceImporter = defaultImporter,
): Promise<void> {
  const modules: DshHostServiceModules = await importer();
  // info Service 子类在构造时自行 ctx.provide，无需额外交付注册
  new modules.invariants.default(ctx);
  mountedProjectionRegistry = new modules.sessionProjection.default(ctx) as unknown as {
    registrations?: Map<string, unknown>;
  };
  mountedSystemPrompt = new modules.systemPrompt.default(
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
  if (modules.shellEnv?.apply) {
    await (ctx.loader as unknown as { create: (entry: unknown) => Promise<unknown> }).create({
      name: '@deepseek-ai/dsh-shell-env',
      config: resolveServiceConfig(modules.shellEnv, { dshHome: process.cwd() }),
    });
  }
  // info 后台任务注册表：官方包只提供抽象类，宿主提供进程内实现
  reflectProvide(ctx, 'jobs', createCordisJobsRegistry());
  // info 工具审批面：策略判定 + approval/request 瀑布 + 回落宿主审批卡
  reflectProvide(ctx, 'approval', createCordisApprovalService(ctx as unknown as CordisEventsContext));
  // info 用户提问面：入参校验 + user-questions/request 瀑布 + 回落宿主问答门
  reflectProvide(
    ctx,
    'userQuestions',
    createCordisUserQuestionService(ctx as unknown as CordisQuestionsContext),
  );
  // info 会话目录面：按会话登记目录 + working-directory/access 瀑布
  mountedWorkingDirectory = createCordisWorkingDirectoryService(
    ctx as unknown as CordisWorkingDirectoryContext,
  );
  reflectProvide(ctx, 'workingDirectory', mountedWorkingDirectory);
  // info HTTP 扩展点：插件注册精确路由 + 请求鉴别器（宿主 Express 承载）
  reflectProvide(ctx, 'connection', createCordisConnectionService());
  // info 会话存储：官方事件溯源实现（append-only 日志 + 内存存储），供插件读写会话历史
  if (modules.sessions) {
    new modules.sessions.default(ctx, undefined as never);
  }
  // info 模型适配器注册表：插件可 registerAdapter 挂自定义 provider 路由
  if (modules.llm) {
    new modules.llm.default(ctx, undefined as never);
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
  const optionalMounts = [
    modules.credentials,
    modules.settings,
    modules.sessionPersistence,
    modules.sessionQuery,
    modules.tokenMeter,
    modules.compaction,
    modules.toolResultPruner,
    modules.sandbox,
    modules.authorization,
    modules.codeRuntime,
    modules.deepseekLlmApiExtensions,
    modules.subagents,
  ];
  for (const module of optionalMounts) {
    if (!module) {
      continue;
    }
    new (asServiceConstructor(module.default))(ctx, undefined as never);
  }
  // info connector 家族：CLI 账户与上游技能（官方包不在默认依赖树，装入后才挂载）
  // info 两者构造都需要按 schema 补齐配置默认值（cliAccounts 依赖 subprocess / systemPrompt 已就绪）
  for (const connectorModule of [modules.cliAccounts, modules.upstreamSkills]) {
    if (!connectorModule) {
      continue;
    }
    const ctor = asServiceConstructor(connectorModule.default);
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
    'invariants',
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
    ['codeRuntime', 'codeRuntime'],
    ['deepseekLlmApiExtensions', 'deepseekLlmApiExtensions'],
    ['cliAccounts', 'cliAccounts'],
    ['upstreamSkills', 'upstreamSkills'],
  ];
  for (const [moduleKey, serviceKey] of optionalKeys) {
    if (modules[moduleKey]) {
      keys.push(serviceKey);
    }
  }
  if (modules.goals) {
    keys.push('goals');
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
  const registrations = mountedProjectionRegistry?.registrations;
  return registrations ? [...registrations.keys()] : [];
}

/**
 * 读取插件注册的系统提示词段文本（供宿主提示词装配并入）
 *
 * 只取插件贡献的段落：宿主的身份、人格与运行时上下文由 IDE 自有体系提供，
 * 因此服务以「不注入内建身份段」配置构造，装配结果里只有插件注册的段落。
 *
 * @returns 段落文本数组（按 order 升序）；服务未挂载或装配失败时为空
 */
export async function readPluginPromptSections(): Promise<string[]> {
  const service = mountedSystemPrompt;
  if (!service?.assemble) {
    return [];
  }
  try {
    const assembly = (await service.assemble()) as {
      sections?: Array<{ name?: string; text?: string }>;
    };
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
  mountedProjectionRegistry = undefined;
  mountedSystemPrompt = undefined;
  mountedWorkingDirectory = undefined;
  resetCordisApprovalResolver();
  resetCordisUserQuestionAnswerer();
  resetCordisSessionDirectoryResolver();
  resetCordisConnection();
  resetServiceCatalog();
}
