// info Hermes 配置清理：仅当 api_key 为平台受管 env 引用时才清除受管键（用户自配保护）

import { stringify as stringifyYaml } from 'yaml';

import type { CliConfigWriteFile } from '../../../../../shared/types/codeCli';
import { HERMES_API_KEY_ENV, HERMES_MANAGED_MODEL_KEYS } from '../constants';
import { parseYamlOrNull } from '../configRender';
import { parseDotenv, renderDotenvFile } from '../dotenv';
import { isHermesManagedRef } from '../configBuilders/hermes';

/**
 * 生成 Hermes 清理写文件列表：
 * - config.yaml：model.api_key === '${YUNA_HERMES_API_KEY}' 时移除受管五键，空 model 段一并删除；
 *   否则不动 yaml（用户自行配置的连接不可由平台误清）
 * - .env：移除 YUNA_HERMES_API_KEY 条目（无该条目时跳过）
 */
export function clearHermesFiles(
  existing: Partial<Record<string, string>>,
): CliConfigWriteFile[] {
  const files: CliConfigWriteFile[] = [];
  const configText = existing['hermes-config'];
  if (configText !== undefined) {
    const config = parseYamlOrNull(configText) ?? {};
    const modelSection =
      config.model && typeof config.model === 'object'
        ? (config.model as Record<string, unknown>)
        : null;
    // info 受管判据：api_key 为 env 引用才算平台注入，用户手填密钥/自定义引用不清理
    if (modelSection && isHermesManagedRef(modelSection.api_key)) {
      for (const key of HERMES_MANAGED_MODEL_KEYS) delete modelSection[key];
      if (Object.keys(modelSection).length === 0) delete config.model;
      files.push({ target: 'hermes-config', content: `${stringifyYaml(config, { lineWidth: 0 })}\n` });
    }
  }

  const envText = existing['hermes-env'];
  if (envText !== undefined) {
    const envMap = parseDotenv(envText);
    if (envMap.has(HERMES_API_KEY_ENV)) {
      envMap.delete(HERMES_API_KEY_ENV);
      files.push({ target: 'hermes-env', content: renderDotenvFile(envMap, envText) });
    }
  }
  return files;
}
