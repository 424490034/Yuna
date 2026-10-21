// info 配置生成 builders 汇聚入口（按工具拆分，保持 ./configBuilders 导出面兼容）

import { CodeCli } from '../../../../../shared/types/codeCli';
import type { CliConfigWriteFile } from './context';
import type { BuildConfigContext, ExistingContent } from './context';
import { buildClaudeFiles } from './claude';
import { buildCodexFiles } from './codex';
import { buildOpenCodeFiles } from './opencode';
import { buildQwenFiles } from './qwen';
import { buildKimiFiles } from './kimi';
import { buildPiFiles } from './pi';
import { buildHermesFiles } from './hermes';
import { buildMinimaxFiles } from './minimax';

export type { CliConfigWriteFile, BuildConfigContext, ExistingContent };
export { validateExistingConfigsParseable } from './context';

/**
 * 构建工具配置写文件列表（provider-less 工具返回空数组）
 * existing 为磁盘已有配置，缺失 target 时视为空配置
 */
export function buildConfigFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent = {},
): CliConfigWriteFile[] {
  const { preset } = ctx;
  switch (preset.id) {
    case CodeCli.CLAUDE_CODE:
      return buildClaudeFiles(ctx, existing);
    case CodeCli.OPENAI_CODEX:
      return buildCodexFiles(ctx, existing);
    case CodeCli.OPEN_CODE:
      return buildOpenCodeFiles(ctx, existing);
    case CodeCli.QWEN_CODE:
      return buildQwenFiles(ctx, existing);
    case CodeCli.KIMI_CODE:
      return buildKimiFiles(ctx, existing);
    case CodeCli.PI:
      return buildPiFiles(ctx, existing);
    case CodeCli.HERMES:
      return buildHermesFiles(ctx, existing);
    case CodeCli.MINIMAX_CODE:
      return buildMinimaxFiles(ctx, existing);
    default:
      return [];
  }
}

// info 清除平台受管配置片段（保留用户自定义配置，保持原导出面兼容）
export { clearConfigFiles } from '../configClear';
