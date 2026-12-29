/**
 * cuaFlowBuiltin — 把 cordis:cua-flow 登记进官方 Loader builtins。
 *
 * 行只在 Windows 的 CUA runtime 组内加载；插件自行声明 tools 依赖，CUA 关闭时
 * 整组不挂载，cua_flow 也随之从模型工具面消失。
 */
import type { Context } from '@deepseek-ai/cordis';
import { installCuaFlowTool, type CuaFlowToolContext } from './cuaFlowTool';

/**
 * 把 cua_flow 内置插件登记进 Loader（幂等）。
 *
 * @param loader 官方 Loader 服务
 * @returns true 表示已注册或已存在
 */
export function registerCuaFlowBuiltin(loader: unknown): boolean {
  const loaderFacet = loader as { builtins?: Record<string, unknown> } | undefined;
  if (!loaderFacet || typeof loaderFacet !== 'object') {
    console.warn('[cuaFlowBuiltin] 注册跳过：loader 服务不可用');
    return false;
  }
  const builtins = loaderFacet.builtins ?? (loaderFacet.builtins = Object.create(null) as Record<string, unknown>);
  if (builtins['cua-flow']) {
    return true;
  }
  // info 官方 pending 语义：宿主 tools 服务可能晚于内置插件声明就绪，
  //      由 inject ['tools'] 延迟激活，激活后注册到根作用域。
  const plugin = {
    name: 'cua-flow',
    inject: ['tools'],
    apply: (ctx: Context) => installCuaFlowTool(ctx as unknown as CuaFlowToolContext),
  };
  builtins['cua-flow'] = plugin;
  return true;
}

/** 重置内置注册状态（测试隔离用） */
export function resetCuaFlowBuiltin(): void {
  // info 注册状态位于 Loader 实例的 builtins 上，测试使用新的 loader 对象即可隔离；
  //      此处保留与其它 builtin 相同的生命周期钩子。
}
