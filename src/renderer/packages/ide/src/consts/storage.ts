/** ide 独立页面 — 存储键定义，与主进程共享键统一由 StoreStorageKey 提供 */
export { StoreStorageKey } from '../../../../../main/consts';

/** ide 本地存储键 */
export enum StorageKey {
  Token = 'TOKEN',
  /** 外部终端 WS token（TOTP 验证后颁发） */
  WsToken = 'WS_TOKEN',
  /** IDE 最近打开的项目路径 */
  IdeRecentProject = 'IDE_RECENT_PROJECT',
  /** IDE 编辑器主题 */
  IdeEditorTheme = 'IDE_EDITOR_THEME',
}
