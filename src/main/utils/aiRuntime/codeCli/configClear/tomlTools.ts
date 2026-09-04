// info 配置清理 TOML 类工具（codex/kimi）

import type { CliConfigWriteFile } from '../../../../../shared/types/codeCli';
import {
  CODEX_MANAGED_TOP_LEVEL_KEYS,
  KIMI_MANAGED_TOP_LEVEL_KEYS,
  KIMI_WRITABLE_SECTION_KEYS,
  YUNA_PROVIDER_PREFIX,
} from '../constants';
import {
  dropFeatureGoalsIfEmpty,
  omitKeysByPrefix,
  parseJson,
  parseTomlSafe,
  renderJson,
  renderToml,
} from '../configRender';
import type { ExistingContent } from './shared';
import { clearCodexApiKeyAuth, stripManagedSection } from './shared';

export function clearCodexFiles(
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const files: CliConfigWriteFile[] = [];
  const authText = existing['codex-auth'];
  if (authText !== undefined) {
    const auth = parseJson(authText);
    if (auth.OPENAI_API_KEY !== undefined || auth.auth_mode === 'apikey') {
      const nextAuth = clearCodexApiKeyAuth(auth);
      if (nextAuth)
        files.push({ target: 'codex-auth', content: renderJson(nextAuth) });
      else files.push({ target: 'codex-auth', delete: true });
    }
  }
  const configText = existing['codex-config'];
  if (configText !== undefined) {
    const next = parseTomlSafe(configText);
    for (const key of CODEX_MANAGED_TOP_LEVEL_KEYS) delete next[key];
    delete next.model;
    delete next.model_provider;
    if (next.model_providers && typeof next.model_providers === 'object') {
      next.model_providers = omitKeysByPrefix(
        next.model_providers as Record<string, unknown>,
        YUNA_PROVIDER_PREFIX,
      );
    }
    dropFeatureGoalsIfEmpty(next);
    files.push({ target: 'codex-config', content: renderToml(next) });
  }
  return files;
}

export function clearKimiFiles(
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const text = existing['kimi-config'];
  if (text === undefined) return [];
  const next = parseTomlSafe(text);
  for (const key of KIMI_MANAGED_TOP_LEVEL_KEYS) delete next[key];
  // info 仅清理 build 实际写入的可写键（thinking.effort 等用户键保留）
  for (const [section, keys] of Object.entries(KIMI_WRITABLE_SECTION_KEYS)) {
    stripManagedSection(next, section, keys);
  }
  for (const section of ['providers', 'models']) {
    if (next[section] && typeof next[section] === 'object') {
      next[section] = omitKeysByPrefix(
        next[section] as Record<string, unknown>,
        YUNA_PROVIDER_PREFIX,
      );
    }
  }
  delete next.default_model;
  return [{ target: 'kimi-config', content: renderToml(next) }];
}
