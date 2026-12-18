/**
 * cordisUiThemeProjection — IDE 配色模式 → 官方 settings ui-theme ns 抹平投影。
 *
 * 官方链路：settings 文档 ns `ui-theme`（值 { preference: light|dark|system }）
 * → dsh-orb watchAppearance 读 describe() 行值 → DSH_ORB_APPEARANCE 环境变量
 * 与 socket appearance 推送 → helper `nativeTheme.themeSource` → 全部辅助窗口
 * `prefers-color-scheme`（悬浮球/聊天窗深浅色与原生 select 弹层配色随之正确）。
 *
 * ui-theme 行由宿主自有模块承载（cordisResolveHook 生成，官方 dsh-client-locale
 * 内部包同款模式：行 id 即 settings ns）。本模块负责把 IDE 设置 ui.colorMode 写进
 * 该行：①宿主服务挂载完成后初值同步；②settingsRpc ui 域变更后 loader 热更
 * （volatile 行不重启，`settings/document-updated` 即时广播给 dsh-orb）。
 */

import { aiLogger } from '../../../../../logger';
import { getRootCtx } from '../cordisRuntime';
import { updateBundleRowConfig } from './cordisBundleMount';

/** ui-theme 行 id（= settings ns，与 cordisBundleOverlay 的宿主行一致） */
const UI_THEME_ROW_ID = 'ui-theme';

/** IDE 配色模式取值域（与 win.ts readIdeColorMode 同口径） */
export type IdeUiColorMode = 'light' | 'dark' | 'system';

/**
 * 归一 IDE 配色模式为官方 ui-theme preference（非法值回落 system）
 *
 * @param raw ui.colorMode 原始值
 * @returns 官方 preference 值
 */
export function normalizeIdeUiColorMode(raw: unknown): IdeUiColorMode {
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system';
}

/**
 * 把 IDE 配色模式写入 ui-theme 行（loader 热更；行未挂载/无 loader 时静默跳过）
 *
 * @param colorMode IDE 配色模式原始值
 * @returns 是否写入成功（行缺席/根 ctx 缺席时 false，功能降级不阻断）
 */
export async function projectIdeColorModeToUiTheme(colorMode: unknown): Promise<boolean> {
  const ctx = getRootCtx();
  if (!ctx) {
    return false;
  }
  const preference = normalizeIdeUiColorMode(colorMode);
  const ok = await updateBundleRowConfig(ctx, UI_THEME_ROW_ID, { preference });
  if (ok) {
    aiLogger.info(`[cordis] ui-theme 投影更新: preference=${preference}`);
    return true;
  }
  return false;
}

/**
 * 触发 ui-theme 投影（fire-and-forget；失败静默不影响调用方主流程）
 *
 * @param colorMode IDE 配色模式原始值
 */
export function triggerIdeColorModeProjection(colorMode: unknown): void {
  void projectIdeColorModeToUiTheme(colorMode).catch(() => undefined);
}
