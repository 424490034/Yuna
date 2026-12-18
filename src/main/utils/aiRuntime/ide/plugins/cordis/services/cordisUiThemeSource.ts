/**
 * cordisUiThemeSource — IDE 设置 ui.colorMode 权威读取（零 electron 依赖）。
 *
 * win.ts 的 readIdeColorMode 同口径：settingsStore → IdeYunaSettingsStore →
 * `ui.colorMode`（light / dark / system，非法值回落 system）。独立成叶模块，
 * 供 cordis 投影服务与测试复用，避免服务挂载文件直连 nodeServer 存储实现。
 */

import { StoreStorageKey } from '../../../../../../consts';
import { settingsStore } from '../../../../../nodeServer/server/ideAsync/settingsRpc';

/** IDE 配色模式取值域 */
export type IdeUiColorMode = 'light' | 'dark' | 'system';

/**
 * 读取 IDE 设置中的配色模式（非法值回落 system）
 *
 * @returns 配色模式（light / dark / system）
 */
export function readIdeUiColorMode(): IdeUiColorMode {
  try {
    const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
      | { ui?: Record<string, unknown> }
      | undefined;
    const raw = stored?.ui?.colorMode;
    return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system';
  } catch {
    return 'system';
  }
}
