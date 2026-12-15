/**
 * workspaceRootChangeNotifier — 窗口工作区根变更的插件贡献刷新广播。
 *
 * 项目级插件（scope=project，装在 <root>/.yuna/plugins）的贡献集合随窗口根变化：
 * 运行态（skills/commands/models/MCP）、客户端槽位（设置分区/模型 label 让位面等）
 * 都按窗口根实时解析，但渲染层两条消费链只在「插件变更」时重拉。
 * 本模块把「窗口根变更」并入同一广播（复用 pluginsChanged 通道），让两条链
 * 在切项目/切 editor 窗口项目时同步刷新，消除跨项目贡献残留。
 *
 * 口径：不做事前去重——多窗口场景（窗口 A 已在根 X，窗口 B 从 Y 切到 X）
 * 同根广播若被抑制会让 B 的消费链保持 Y 态残留；重复广播是无害的幂等重拉。
 */
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';

/**
 * 窗口工作区根变更后广播插件贡献刷新
 *
 * 传入窗口 id 时仅定向通知该窗口（各窗口项目根相互独立）；缺省保持全量广播兼容。
 *
 * @param root 变更后的窗口工作区根（null=关闭工作区；undefined=不更新）
 * @param yunaWinId 调用窗口 id（缺省为全量广播）
 */
export function notifyWorkspaceRootChanged(
  root: string | null | undefined,
  yunaWinId?: string,
): void {
  if (root === undefined) {
    return;
  }
  // info 复用 pluginsChanged 通道：渲染层槽位装配与运行态两条消费链已订阅该广播
  if (yunaWinId) {
    broadcastToYunaWindows('yuna-shell:pluginsChanged', undefined, {
      winIds: new Set([yunaWinId]),
    });
    return;
  }
  broadcastToYunaWindows('yuna-shell:pluginsChanged');
}
