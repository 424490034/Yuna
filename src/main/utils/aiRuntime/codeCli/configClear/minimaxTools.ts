// info MiniMax Code 配置清理：循环移除全部受管供应商条目，并移除指向它们的 defaultModel
// info 使用 Document 原位改写，保留用户注释与其余段落

import { isMap } from 'yaml';

import type { CliConfigWriteFile } from '../../../../../shared/types/codeCli';
import {
  MINIMAX_DEFAULT_MODEL_KEY,
  MINIMAX_DEFAULT_MODEL_REF_PREFIX,
} from '../constants';
import {
  deleteManagedMinimaxProviders,
  parseMinimaxDocument,
} from '../configBuilders/minimax';

/**
 * 生成 MiniMax Code 清理写文件列表：
 * - 无受管供应商条目时返回空数组（用户自建配置不触碰）
 * - defaultModel 指向被删供应商时一并移除，否则保留用户自选模型
 * - custom_provider 表清空后删除空表
 */
export function clearMinimaxFiles(
  existing: Partial<Record<string, string>>,
): CliConfigWriteFile[] {
  const configText = existing['minimax-config'];
  if (configText === undefined) return [];

  const document = parseMinimaxDocument(configText);
  const deletedKeys = deleteManagedMinimaxProviders(document);
  if (deletedKeys.length === 0) return [];

  const remainingTable = document.getIn(['custom_provider']);
  if (isMap(remainingTable) && remainingTable.items.length === 0) {
    document.delete('custom_provider');
  }

  const defaultModel = document.get(MINIMAX_DEFAULT_MODEL_KEY);
  if (typeof defaultModel === 'string') {
    const managedPrefixes = deletedKeys.map(
      (key) => `${MINIMAX_DEFAULT_MODEL_REF_PREFIX}${key}/`,
    );
    if (managedPrefixes.some((prefix) => defaultModel.startsWith(prefix))) {
      document.delete(MINIMAX_DEFAULT_MODEL_KEY);
    }
  }
  return [{ target: 'minimax-config', content: document.toString() }];
}
