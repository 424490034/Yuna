// info QuickPanel 模块统一导出
// info 基于 Cherry Studio quickPanel/index.ts 设计迁移

export {
  createComposerSuggestionQuickPanelItem,
  getComposerCursorTextOffset,
  getComposerInputLeafText,
  getComposerInputText,
  getComposerPositionAtTextOffset,
  getComposerSuggestionTriggerContext,
  getComposerTextOffset,
  hasComposerQuickPanelTriggerBoundary,
  ROOT_QUICK_PANEL_ALLOWED_PREFIXES,
  type ComposerSuggestionItem,
} from './bridge';
export { getQuickPanelSearchAliases } from './searchAliases';
export { ComposerPanelSymbol } from './symbols';