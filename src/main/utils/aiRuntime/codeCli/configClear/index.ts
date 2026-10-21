// info 配置清理 builders 汇聚入口（按 JSON/TOML 工具拆分，保持 ./configClear 导出面兼容）

import { CodeCli } from '../../../../../shared/types/codeCli';
import type {
  CliConfigWriteFile,
  CodeCliToolPreset,
} from '../../../../../shared/types/codeCli';
import { clearClaudeFiles } from './jsonTools';
import { clearOpenCodeFiles } from './jsonTools';
import { clearQwenFiles } from './jsonTools';
import { clearPiFiles } from './jsonTools';
import { clearCodexFiles, clearKimiFiles } from './tomlTools';
import { clearHermesFiles } from './hermesTools';
import { clearMinimaxFiles } from './minimaxTools';
import type { ExistingContent } from './shared';

export { clearCodexApiKeyAuth } from './shared';

/**
 * 生成清理写文件列表（移除平台受管键，保留用户配置）
 * existing 为磁盘现有文件内容（target -> 文本），缺失则跳过
 */
export function clearConfigFiles(
  preset: CodeCliToolPreset,
  existing: ExistingContent = {},
): CliConfigWriteFile[] {
  switch (preset.id) {
    case CodeCli.CLAUDE_CODE:
      return clearClaudeFiles(existing);
    case CodeCli.OPENAI_CODEX:
      return clearCodexFiles(existing);
    case CodeCli.OPEN_CODE:
      return clearOpenCodeFiles(existing);
    case CodeCli.QWEN_CODE:
      return clearQwenFiles(existing);
    case CodeCli.KIMI_CODE:
      return clearKimiFiles(existing);
    case CodeCli.PI:
      return clearPiFiles(existing);
    case CodeCli.HERMES:
      return clearHermesFiles(existing);
    case CodeCli.MINIMAX_CODE:
      return clearMinimaxFiles(existing);
    default:
      return [];
  }
}
