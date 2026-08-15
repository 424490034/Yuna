// info 编码 CLI 配置读取/清除 handler（raw 编辑回显 + 清除平台受管配置片段）

import {
  getCliConfigTargets,
  isFileConfiguredCli,
} from '../../../../../../shared/types/codeCli';
import type { CodeCliId } from '../../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../shared/data/presets/codeCliTools';
import {
  clearConfigFiles,
  validateExistingConfigsParseable,
} from '../../../../aiRuntime/codeCli/configBuilders';
import {
  writeConfigFiles as writeConfigFilesTx,
  readAllConfigFiles,
} from '../../../../aiRuntime/codeCli/configWriter';
import { enqueueWrite } from './runtime';

// info 读取磁盘上已生成的配置文件（供 raw 编辑回显）
export async function readConfigFilesHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { files: { target: string; content: string | null }[] } }> {
  const { toolId } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  if (!preset || !isFileConfiguredCli(preset.id))
    return { data: { files: [] } };
  const targets = getCliConfigTargets(preset.id);
  const contents = await readAllConfigFiles(targets);
  return {
    data: {
      files: targets.map((target) => ({
        target,
        content: contents[target] ?? null,
      })),
    },
  };
}

// info 清除平台受管配置片段（保留用户自定义配置）
export async function clearConfigHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { success: boolean; message?: string } }> {
  const { toolId } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  if (!preset || !isFileConfiguredCli(preset.id))
    return { data: { success: true } };
  const targets = getCliConfigTargets(preset.id);
  const existing = await readAllConfigFiles(targets);
  // info 写回防护：磁盘配置语法错误时中止，避免解析为空后覆盖清空用户原有配置
  const parseError = validateExistingConfigsParseable(existing);
  if (parseError) return { data: { success: false, message: parseError } };
  const files = clearConfigFiles(preset, existing);
  if (files.length === 0) return { data: { success: true } };
  const result = await enqueueWrite(() => writeConfigFilesTx(preset.id, files));
  return {
    data: result.ok
      ? { success: true }
      : { success: false, message: result.message },
  };
}
