/**
 * providerOauthDefaultModel — OAuth 登录后默认模型决策纯核
 * 对齐 Async appendOAuthLoginProvider 语义：已有默认模型保持不变（返回 undefined 不覆盖用户选择）；
 * 无默认时在该 provider 名下条目中选偏好 requestName 命中项，回落首个条目
 */

/** OAuth provider 种类 */
export type ProviderOauthKind = 'codex' | 'claude' | 'antigravity';

/** 各 provider 的偏好默认模型 requestName（2026-09 对齐官方当前主力：codex 编程旗舰 / claude Sonnet 5 / antigravity Gemini 3 Pro Preview） */
export const PREFERRED_OAUTH_MODEL_REQUEST_NAME: Record<ProviderOauthKind, string> = {
  codex: 'gpt-5.3-codex',
  claude: 'claude-sonnet-5',
  antigravity: 'gemini-3-pro-preview',
};

/** 渲染层 UserModelEntry 宽松形状（仅取决策所需字段） */
export interface DefaultModelEntryLike {
  id?: unknown;
  providerId?: unknown;
  requestName?: unknown;
}

/**
 * 计算登录后应自动选中的默认模型条目 id
 * @param currentDefault 用户当前默认模型（存在即不覆盖，返回 undefined）
 * @returns 应选中的条目 id；无需变更/无可选条目时返回 undefined
 */
export function computeDefaultModel(input: {
  kind: ProviderOauthKind;
  currentDefault?: unknown;
  providerId: string;
  entries: DefaultModelEntryLike[];
}): string | undefined {
  // info 已有默认模型：保持用户既有选择（对齐 Async currentDefault 优先）
  const current = typeof input.currentDefault === 'string' ? input.currentDefault.trim() : '';
  if (current) {
    return undefined;
  }

  // info 仅在该 provider 名下条目中挑选（多 provider 隔离）
  const scoped = input.entries.filter((entry) => entry.providerId === input.providerId);
  if (scoped.length === 0) {
    return undefined;
  }

  // info 偏好 requestName 命中优先，回落首个条目（对齐 Async preferredModelEntry）
  const preferredRequestName = PREFERRED_OAUTH_MODEL_REQUEST_NAME[input.kind];
  const preferred = scoped.find(
    (entry) => String(entry.requestName ?? '').trim() === preferredRequestName,
  );
  const picked = preferred ?? scoped[0];
  const id = String(picked?.id ?? '').trim();
  return id || undefined;
}
