/**
 * cordisRuntime.types — cordis 插件运行时的适配层类型契约。
 *
 * 定义宿主侧与 cordis Loader 之间的最小接口面：插件条目、运行时状态、错误事件。
 * 仅在官方服务构造面需要时引用 cordis 的 Context 类型。
 */
import type { Context } from '@deepseek-ai/cordis';

/** 插件条目（宿主持久化的启停记录） */
export interface CordisPluginEntry {
  /** 稳定 id（工作区内唯一） */
  id: string;
  /** 模块地址：file:// 绝对 URL 或裸包名 */
  modulePath: string;
  /** 传给 apply(ctx, config) 的原始配置 */
  config?: unknown;
  /** 是否启用（启动时按启用集恢复；缺省视为启用） */
  enabled?: boolean;
}

/** 插件模块加载器（可替换 Loader 内部导入实现） */
export interface CordisModuleLoader {
  /**
   * 按 specifier 导入插件模块
   *
   * @param specifier 模块地址（裸包名 / 绝对路径 / file URL）
   * @param baseUrl 解析基址
   * @returns 插件模块导出对象
   */
  import(specifier: string, baseUrl?: string): Promise<unknown>;
}

/** 官方能力服务包（invariants / sessionProjections / systemPrompt）的最小构造面 */
export interface DshHostServiceModules {
  /**
   * invariants 服务模块（默认导出为 Service 子类）
   *
   * 该包只在旧版本线发布；新版本线（0.2.x）已移除该服务。
   * 可选：缺失时不挂载，依赖它的插件按 preflight 判定为缺服务。
   * 按 `unknown` 接收：新旧版本线该包的导出形态不同，挂载处统一用 asServiceConstructor 收窄。
   */
  invariants?: { default: unknown };
  /** sessionProjections 服务模块 */
  sessionProjection: { default: new (ctx: Context) => unknown };
  /** systemPrompt 服务模块（构造接收配置） */
  systemPrompt: { default: new (ctx: Context, config: Record<string, unknown>) => unknown };
  /** 本地文件系统后端（提供 ctx.fs；Config 为 Schemastery schema，需先解析默认值） */
  fsLocal?: { default: DshServiceConstructor };
  /** 本地子进程后端（提供 ctx.subprocess） */
  subprocessLocal?: { default: DshServiceConstructor };
  /** 进程内后台任务注册表（提供 ctx.jobs） */
  jobsLocal?: { default: DshServiceConstructor };
  /** 本地 shell 执行后端（提供 ctx.shell） */
  bashLocal?: { default: DshServiceConstructor };
  /** Windows PowerShell 执行后端（提供 ctx.shell；与 bashLocal 二选一） */
  pwshLocal?: { default: DshServiceConstructor };
  /** shell 环境变量注册表（提供 ctx.shellEnv；插件形态，经 Loader 挂载） */
  shellEnv?: {
    /** 插件 apply */
    apply: (ctx: Context, config?: Record<string, unknown>) => void | Promise<void>;
    /** Schemastery schema */
    Config?: DshConfigSchema;
  };
  /** agent 注册表（提供 ctx.agents；官方实现类可直接实例化） */
  agents?: { default: DshServiceConstructor };
  /** 目标服务（提供 ctx.goals；构造需 agents + sessionProjections 就绪） */
  goals?: { default: DshServiceConstructor };
  /** 会话存储（提供 ctx.sessions；官方事件溯源实现可直接实例化） */
  sessions?: { default: DshServiceConstructor };
  /** 模型适配器注册表（提供 ctx.llm；官方实现可直接实例化） */
  llm?: { default: DshServiceConstructor };
  /** 子代理注册表（提供 ctx.subagents；官方实现可直接实例化） */
  subagents?: { default: DshServiceConstructor };
  /**
   * 子代理传输提供者（插件形态：向 ctx.subagents 注册 spawn / fork 传输）。
   *
   * 官方导出为 `{ apply, Config, inject, name }`，其 `apply` 的配置参数被限定为
   * 包内具体 Config 类型，与宿主通用配置面不同型，故按 unknown 接收并在挂载处断言。
   */
  subagentSpawn?: unknown;
  /** 子代理上下文继承提供者（插件形态；同 subagentSpawn 口径） */
  subagentFork?: unknown;
  /** 附件本地后端（提供 ctx.attachments；官方 AttachmentStore 为抽象类不可直接构造） */
  attachmentLocal?: { default: DshServiceConstructor };
  /**
   * 其余官方能力服务（凭据/设置/持久化/查询/计量/压缩/裁剪/沙箱/授权/代码运行时/LLM 扩展）。
   *
   * 官方多数为抽象接缝：TypeScript 类型上不可 `new`，但运行时构造函数会注册服务键。
   * 故统一按 `unknown` 接收，挂载处用 `asServiceConstructor` 断言（见探测脚本结论）。
   */
  credentials?: { default: unknown };
  /** 凭据本地文件实现（提供 ctx.credentials 的落地读写；显式 path/dshHome 配置） */
  credentialsLocal?: { default: DshServiceConstructor };
  settings?: { default: unknown };
  sessionPersistence?: { default: unknown };
  sessionQuery?: { default: unknown };
  tokenMeter?: { default: unknown };
  compaction?: { default: unknown };
  toolResultPruner?: { default: unknown };
  sandbox?: { default: unknown };
  authorization?: { default: unknown };
  /**
   * PTC 代码运行时（提供 ctx.codeRuntime / ctx.ptcRuntime）
   *
   * 新版本线已将其替换为 ptcRuntime，故按可选处理：缺失时不挂载。
   */
  codeRuntime?: { default: unknown };
  /**
   * PTC 代码运行时（新命名，提供 ctx.ptcRuntime）
   *
   * 与 codeRuntime 二选一：装到新版即走此键，旧版走 codeRuntime。
   */
  ptcRuntime?: { default: unknown };
  deepseekLlmApiExtensions?: { default: unknown };
  /**
   * CLI 账户服务（提供 ctx.cliAccounts；官方包不在默认依赖树，主仓安装后自动挂载）
   *
   * 官方实现为 `Service` 子类，构造需给出配置（命令超时上限）且依赖 subprocess / systemPrompt。
   */
  cliAccounts?: { default: unknown };
  /**
   * 上游技能服务（提供 ctx.upstreamSkills；官方包不在默认依赖树，主仓安装后自动挂载）
   *
   * 官方实现为 `Service` 子类，构造需给出配置（下载前缀与超时）且依赖 skills。
   */
  upstreamSkills?: { default: unknown };
  /**
   * MCP 服务器管理器（提供 ctx.mcpManager；官方包不在默认依赖树，主仓安装后自动挂载）
   *
   * 官方实现为 `Service` 子类（inject: tools），connector 家族中 notion / linear / tencent-docs 依赖该键。
   */
  mcpManager?: { default: unknown };
  /**
   * 插件 Web 服务器（提供 ctx.webServer；官方包承载插件 HTTP 面板/静态资源路由）
   *
   * 官方实现为 `Service` 子类，构造接收配置（监听地址/端口等，按 schema 补齐默认值）。
   */
  webServer?: { default: unknown };
  /**
   * 代理默认模型服务（提供 ctx.agentDefaultModel；插件按会话取默认模型配置）
   *
   * 官方实现为 `Service` 子类，构造接收配置（默认模型标识等）。
   */
  agentDefaultModel?: { default: unknown };
  /**
   * 官方模型目录控制器：提供 ctx.modelController（catalog / initializeDefaultModel）
   *
   * 官方实现为 `TypertRemoteService` 类（namespace: models），消费 ctx.llm 与
   * ctx.agentDefaultModel；dsh-orb 等插件经 modelController.catalog() 读取
   * provider 分组模型目录（数据源即宿主 llm registry = IDE 内部模型）。
   */
  modelController?: { default: unknown };
}

/** 服务构造函数（可带 Schemastery 配置 schema） */
export interface DshServiceConstructor {
  /**
   * 构造服务实例（内部自行 ctx.provide）
   *
   * @param ctx cordis Context
   * @param config 已补齐默认值的配置
   */
  new (ctx: Context, config: never): unknown;
  /** Schemastery 配置 schema（可调用即解析默认值） */
  Config?: DshConfigSchema;
}

/** cordis 函数式插件模块（apply + Config + inject 形态） */
export interface DshPluginFunctionModule {
  /**
   * 插件入口
   *
   * @param ctx cordis Context
   * @param config 已补齐默认值的配置
   */
  apply: (ctx: Context, config: never) => void | Promise<void>;
  /** Schemastery 配置 schema */
  Config?: DshConfigSchema;
  /** 依赖服务声明 */
  inject?: readonly string[];
}

/**
 * 把模块导出断言为函数式插件面
 *
 * @param value 模块导出
 * @returns 函数式插件面；不符合形态时 null
 */
export function asPluginFunctionModule(value: unknown): DshPluginFunctionModule | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const apply = (value as { apply?: unknown }).apply;
  if (typeof apply !== 'function') {
    return null;
  }
  return value as DshPluginFunctionModule;
}

/**
 * 抽象服务接缝的构造函数面。
 *
 * 官方部分包（如 credentials）把服务声明为抽象类：TypeScript 类型上不可 `new`，
 * 但运行时构造函数本身可用且会 `ctx.provide` 注册服务键，插件依赖可满足。
 */
export interface DshAbstractServiceConstructor {
  /**
   * 构造服务实例（运行时可用；类型层不保证有实现方法）
   *
   * @param ctx cordis Context
   * @param config 已补齐默认值的配置
   */
  new (ctx: Context, config: never): unknown;
  /** Schemastery 配置 schema（可调用即解析默认值） */
  Config?: DshConfigSchema;
}

/**
 * 把任意构造函数按运行时可构造处理（用于官方抽象接缝）
 *
 * @param value 模块默认导出
 * @returns 可构造的服务构造器
 */
export function asServiceConstructor(value: unknown): DshServiceConstructor {
  return value as DshServiceConstructor;
}

/** Schemastery 配置 schema（可调用并按默认值解析配置） */
export interface DshConfigSchema {
  /**
   * 解析配置（补齐默认值）
   *
   * @param input 原始配置
   * @returns 解析后的配置
   */
  (input: Record<string, unknown>): object;
}

/** 官方能力服务导入器（缺省用原生动态 import；测试环境注入 CJS 夹具） */
export type DshHostServiceImporter = () => Promise<DshHostServiceModules>;

/** 运行时初始化选项 */
export interface CordisRuntimeOptions {
  /** cordis.yml 路径（Loader 配置文件名；不存在亦可运行） */
  filename: string;
  /** 模块解析基址（相对 specifier 的根） */
  baseDir: string;
  /** root Include 配置文件绝对路径（缺省按用户数据目录推导） */
  includeConfigPath?: string;
  /** 自定义模块加载器（缺省用运行时原生动态 import；测试环境必须注入） */
  moduleLoader?: CordisModuleLoader;
  /** 官方能力服务导入器（缺省用原生动态 import；jest 沙箱必须注入） */
  hostServiceImporter?: DshHostServiceImporter;
  /**
   * bundle 行驱动挂载官方能力服务（缺省启用）
   *
   * 服务面随官方组合数据（dsh-base patch + 宿主 overlay）演进，官方新增行
   * 零宿主代码改动；已真机验证与直挂路径行为等价（57+3 行全挂载、四插件
   * client/槽位/模型全链路通过）。置 false 可回落旧直挂路径（回滚口）。
   */
  bundleRowMount?: boolean;
}

/** 插件加载结果 */
export interface CordisPluginLoadResult {
  /** 插件 id */
  id: string;
  /** 是否激活成功（fiber ACTIVE） */
  active: boolean;
  /** 未激活原因（依赖缺席 / 配置非法 / 导入失败） */
  reason?: string;
}

/** 插件错误事件 */
export interface CordisPluginErrorEvent {
  /** 插件 id */
  id: string;
  /** 错误对象 */
  error: Error;
}
