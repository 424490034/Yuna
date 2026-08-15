// info 配置清理 builders 共享工具：受管 section 清理 / Codex auth 恢复判断

import { asRecord } from '../configRender';

// info 现有磁盘文件内容（target -> 文本）
export type ExistingContent = Partial<Record<string, string>>;

/** 清理 JSON section 下受管 keys（空 section 直接删除） */
export function stripManagedSection(
  target: Record<string, unknown>,
  section: string,
  keys: readonly string[],
): void {
  const nextSection = asRecord(target[section]);
  for (const key of keys) delete nextSection[key];
  if (Object.keys(nextSection).length > 0) target[section] = nextSection;
  else delete target[section];
}

/** Codex auth 是否可恢复为 chatgpt 登录（tokens 与 last_refresh 完整） */
function hasRestorableCodexChatgptAuth(
  auth: Record<string, unknown>,
): boolean {
  const tokens = asRecord(auth.tokens);
  const hasCompleteTokens = ['id_token', 'access_token', 'refresh_token'].every(
    (key) =>
      typeof tokens[key] === 'string' &&
      (tokens[key] as string).trim().length > 0,
  );
  const lastRefresh = auth.last_refresh;
  const hasValidLastRefresh =
    typeof lastRefresh === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      lastRefresh,
    ) &&
    Number.isFinite(Date.parse(lastRefresh));
  return hasCompleteTokens && hasValidLastRefresh;
}

/** 清除 Codex apiKey 认证：删除 API key，tokens 完整时恢复 chatgpt 登录，否则返回 null（删除文件） */
export function clearCodexApiKeyAuth(
  existingAuth: Record<string, unknown>,
): Record<string, unknown> | null {
  const nextAuth = { ...existingAuth };
  delete nextAuth.OPENAI_API_KEY;

  if (hasRestorableCodexChatgptAuth(nextAuth)) {
    nextAuth.auth_mode = 'chatgpt';
    return nextAuth;
  }

  return null;
}
