/**
 * yuna ui 外观域广播纯核心：外观键白名单与补丁裁剪。
 * ui 持久化桶混合外观键与布局键（sidebarLayout/layoutMode 等），
 * 跨窗口广播只允许外观键子集，避免布局写入重置其他窗口外观。
 */

/** ui 域中的外观键白名单（与渲染层 appearanceToUiPatch 字段保持同构） */
export const UI_APPEARANCE_KEYS: readonly string[] = [
  'colorMode',
  'fontPreset',
  'uiFontPreset',
  'codeFontPreset',
  'themePresetId',
  'accentColor',
  'backgroundColor',
  'foregroundColor',
  'translucentSidebar',
  'contrast',
  'usePointerCursors',
  'uiFontSize',
  'codeFontSize',
];

/**
 * 从 ui 补丁裁剪外观键子集
 * @param ui 本次写入的 ui 域补丁
 * @returns 外观键子集；不含任何外观键时返回 null（调用方应跳过广播）
 */
export function pickYunaUiAppearance(ui: Record<string, unknown>): Record<string, unknown> | null {
  const appearanceKeys = UI_APPEARANCE_KEYS.filter((k) => k in ui);
  if (appearanceKeys.length === 0) {
    return null;
  }
  const appearance: Record<string, unknown> = {};
  for (const key of appearanceKeys) {
    appearance[key] = ui[key];
  }
  return appearance;
}
