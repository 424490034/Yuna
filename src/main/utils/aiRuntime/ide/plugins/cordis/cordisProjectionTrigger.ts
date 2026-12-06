/**
 * cordisProjectionTrigger — cordis provider 投影刷新触发器（零静态依赖叶模块）。
 *
 * nodeServer 账号路由/设置 RPC 在平台账户或 roleModels/models 域变更后调用：
 * 动态 import cordisRuntime（顶部含 electron）取 refreshIdeProviderProjection 执行。
 * 动态 import 双重目的：①避免 nodeServer → cordisRuntime 加载期循环依赖；
 * ②jest 环境加载 electron 失败时静默，不阻断主流程。
 */

/**
 * 触发 IDE provider 投影刷新（fire-and-forget；失败静默不影响调用方主流程）
 */
export function triggerIdeProviderProjectionRefresh(): void {
  void import('./cordisRuntime')
    .then(({ refreshIdeProviderProjection }) => refreshIdeProviderProjection())
    .catch(() => undefined);
}
