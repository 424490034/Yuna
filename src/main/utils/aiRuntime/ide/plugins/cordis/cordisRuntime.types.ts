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
  /** invariants 服务模块（默认导出为 Service 子类） */
  invariants: { default: new (ctx: Context) => unknown };
  /** sessionProjections 服务模块 */
  sessionProjection: { default: new (ctx: Context) => unknown };
  /** systemPrompt 服务模块（构造接收配置） */
  systemPrompt: { default: new (ctx: Context, config: Record<string, unknown>) => unknown };
  /** 本地文件系统后端（提供 ctx.fs；Config 为 Schemastery schema，需先解析默认值） */
  fsLocal?: { default: DshServiceConstructor };
  /** 本地子进程后端（提供 ctx.subprocess） */
  subprocessLocal?: { default: DshServiceConstructor };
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
  /** 自定义模块加载器（缺省用运行时原生动态 import；测试环境必须注入） */
  moduleLoader?: CordisModuleLoader;
  /** 官方能力服务导入器（缺省用原生动态 import；jest 沙箱必须注入） */
  hostServiceImporter?: DshHostServiceImporter;
}/** 插件加载结果 */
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
