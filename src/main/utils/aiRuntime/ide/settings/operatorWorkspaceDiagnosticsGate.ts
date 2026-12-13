/**
 * 工作区诊断操作者安全门：仅操作者（全局）设置层可开启，项目配置不可覆写。
 * 统一供 LSP 工作区诊断（file="*"）与 cleanse 项目检查器执行判定，不新增执行路径。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';

/** 设置键（点分） */
export const WORKSPACE_DIAGNOSTICS_SETTING_KEY = 'lsp.workspaceDiagnostics';

/** 默认值：与内核一致默认开启，仅操作者层可改为关闭 */
export const WORKSPACE_DIAGNOSTICS_DEFAULT = true;

/** 工作区诊断被关闭时的统一回执文案 */
export const WORKSPACE_DIAGNOSTICS_DISABLED_TEXT =
  '工作区诊断已关闭（lsp.workspaceDiagnostics）；请改用具体文件路径或通配符。';

/** 从操作者全局设置读取原始值；异常或未配置视为未设置 */
function readOperatorValue(): unknown {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    const lsp = snapshot?.lsp;
    if (!lsp || typeof lsp !== 'object' || Array.isArray(lsp)) {
      return undefined;
    }
    return (lsp as Record<string, unknown>).workspaceDiagnostics;
  } catch {
    return undefined;
  }
}

/**
 * 判定操作者是否允许工作区诊断。
 * 仅读取全局操作者层，不读取项目层，因此受控仓库无法自行开启。
 * @param readValue 读取器（测试注入；缺省读全局设置）
 */
export function isOperatorWorkspaceDiagnosticsEnabled(
  readValue: () => unknown = readOperatorValue,
): boolean {
  const raw = readValue();
  return typeof raw === 'boolean' ? raw : WORKSPACE_DIAGNOSTICS_DEFAULT;
}
