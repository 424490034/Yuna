// info 整合包错误码转文案
// info 主进程只返回稳定错误码，渲染层按当前语言展示

import type { TFunction } from '../../../i18n/types';

/** 已知错误码到 i18n 键 */
const ERROR_KEYS: Record<string, string> = {
  'pack-invalid-path': 'settings.localModels.pack.error.invalidPath',
  'pack-invalid-manifest': 'settings.localModels.pack.error.invalidManifest',
  'pack-no-usable-resource': 'settings.localModels.pack.error.noUsableResource',
  'pack-root-missing': 'settings.localModels.pack.error.rootMissing',
  'pack-mount-missing': 'settings.localModels.pack.error.mountMissing',
};

/** 解析错误文案 */
export function resolveLocalModelPackError(
  error: string | undefined,
  t: TFunction,
): string | undefined {
  if (!error) return undefined;
  const key = ERROR_KEYS[error];
  if (key) return t(key);
  return error;
}
