/**
 * guiToolsBuiltin — `cordis:gui-tools` 内置插件注册器（方案 B）。
 *
 * 职责：
 *   1. 把 GUI 结构化工具插件登记进 loader.builtins（行名 `cordis:gui-tools` 解析）
 *   2. 插件激活时解析宿主依赖并经 installGuiTools 在 preset scope 注册 13 个工具
 *   3. 宿主依赖（官方 tools 服务 + 截图裁剪）由宿主注入 resolveHost 闭包；解析失败时跳过注册（告警）
 *
 * 约束：插件只做 ctx.tools.register（preset scope 隔离域禁止发布根域服务）。
 */
import type { Context } from '@deepseek-ai/cordis';
import { installGuiTools, type GuiToolsHost } from './guiPlugin';

/** 宿主依赖解析器（运行时官方 tools 服务就绪后调用） */
export type GuiHostResolver = () => GuiToolsHost | undefined;

/** 宿主依赖解析器（模块级单例；宿主装配时注入） */
let hostResolver: GuiHostResolver | undefined;

/**
 * 注入宿主依赖解析器（cordisRuntime 启动时调用）
 *
 * @param resolver 解析器（undefined 表示清空）
 */
export function setGuiToolsHostResolver(resolver: GuiHostResolver | undefined): void {
  hostResolver = resolver;
}

/** 重置内置注册状态（测试隔离） */
export function resetGuiToolsBuiltin(): void {
  hostResolver = undefined;
}

/**
 * 把 GUI 工具插件登记进 loader.builtins（幂等）
 *
 * @param loader 官方 Loader 服务（含 builtins 表）
 * @param options 宿主依赖注入（resolveHost 缺省读模块级单例）
 * @returns true 表示已注册或已存在；false 表示跳过（原因走告警日志）
 */
export function registerGuiToolsBuiltin(
  loader: unknown,
  options: { resolveHost?: GuiHostResolver } = {},
): boolean {
  const loaderFacet = loader as { builtins?: Record<string, unknown> } | undefined;
  if (!loaderFacet || typeof loaderFacet !== 'object') {
    aiLoggerWarn('注册跳过：loader 服务不可用（须传官方 Loader 实例）');
    return false;
  }
  const builtins = loaderFacet.builtins ?? (loaderFacet.builtins = Object.create(null) as Record<string, unknown>);
  if (builtins['gui-tools']) {
    return true;
  }
  const resolver = options.resolveHost ?? hostResolver;
  if (!resolver) {
    aiLoggerWarn('缺少宿主依赖解析器，跳过注册');
    return false;
  }
  // info 官方 pending 语义：声明 inject ['tools','computerUse'] 后，宿主服务未就绪时
  //      entry 保持 pending（audit 在宿主 loader settle 后重审计），激活时 apply 再装
  //      13 个工具；preset scope 为隔离域，未声明 inject 的服务属性读取会被 cordis
  //      拒绝（cannot get property ... without inject）；cordis registry.plugin 仅接受
  //      function 或带 apply 方法的对象，必须用 apply 而非 init
  const plugin = {
    name: 'gui-tools',
    inject: ['tools', 'computerUse'],
    apply: (ctx: Context) => installGuiToolsInScope(ctx, resolver),
  };
  builtins['gui-tools'] = plugin;
  return true;
}

/**
 * 在 preset scope 上下文安装 GUI 工具（installGuiTools 包装）
 *
 * @param ctx preset scope 上下文
 * @param resolver 宿主依赖解析器
 * @returns 卸载函数
 */
function installGuiToolsInScope(ctx: Context, resolver: GuiHostResolver): () => void {
  const host = resolver();
  if (!host) {
    throw new Error('gui-tools 插件激活失败：宿主依赖解析为空（官方 tools 服务未就绪）');
  }
  return installGuiTools(ctx, host);
}

/** 结构化日志输出（aiLogger 缺省告警通道；避免静态 import logger 造成测试耦合） */
function aiLoggerWarn(message: string): void {
  // info 主进程日志经宿主 logger 注入；builtin 注册早于 logger 模块加载时 console 兜底
  console.warn(`[guiToolsBuiltin] ${message}`);
}
