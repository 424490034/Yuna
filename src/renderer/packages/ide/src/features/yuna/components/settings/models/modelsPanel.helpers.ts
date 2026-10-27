/**
 * 模型面板共享工具：平台提供商判定与 OAuth 用量文案。
 */

import type { AppLocale, TFunction } from '../../../i18n';
import type { UserLlmProvider } from '../../../utils/modelCatalog';

/** 平台已配置提供商的稳定 id 前缀（由 openclawModelBridge 写入） */
export const OPENCLAW_PROVIDER_ID_PREFIX = 'ocp-';

/** OAuth 用量展示文案 */
export type OAuthUsageDisplay = {
	tone: 'ok' | 'warn' | 'muted';
	title: string;
	body: string;
	meta?: string;
};

/** 解析提供商关联的平台账户 key（ocp- 前缀取账户 id，已迁移取迁移目标账户；无关联返回 null） */
export function resolvePlatformAccountKey(provider: UserLlmProvider): string | null {
	if (provider.id.startsWith(OPENCLAW_PROVIDER_ID_PREFIX)) {
		return provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length);
	}
	const migrated = (provider.migratedToAccountId ?? '').trim();
	return migrated || null;
}

/** 按语言格式化数字（两位小数内） */
export function formatOAuthNumber(value: number | undefined, locale: AppLocale): string {
	if (value == null || !Number.isFinite(value)) {
		return '';
	}
	return new Intl.NumberFormat(locale === 'zh-CN' ? 'zh-CN' : 'en-US', {
		maximumFractionDigits: 2,
	}).format(value);
}

/** 构建 OAuth 用量展示文案（无 OAuth 信息返回 null） */
export function providerOAuthUsageDisplay(
	provider: UserLlmProvider,
	locale: AppLocale,
	t: TFunction,
): OAuthUsageDisplay | null {
	const auth = provider.oauthAuth;
	if (auth?.provider === 'codex') {
		const plan = auth.planType?.trim();
		return {
			tone: 'muted',
			title: t('settings.oauthUsage.remainingTitle'),
			body: plan
				? t('settings.oauthUsage.codexPlan', { plan })
				: t('settings.oauthUsage.codexUnknown'),
		};
	}
	if (auth?.provider !== 'antigravity') {
		return null;
	}
	const usage = auth.usage;
	if (!usage || usage.provider !== 'antigravity' || !usage.known) {
		return {
			tone: 'muted',
			title: t('settings.oauthUsage.remainingTitle'),
			body: t('settings.oauthUsage.antigravityUnknown'),
		};
	}
	const amount = formatOAuthNumber(usage.creditAmount, locale);
	const minimum = formatOAuthNumber(usage.minCreditAmount, locale);
	const parts = [
		amount
			? t('settings.oauthUsage.antigravityCredits', { amount })
			: t('settings.oauthUsage.antigravityUnknown'),
		minimum ? t('settings.oauthUsage.antigravityMinimum', { minimum }) : '',
		usage.paidTierId ? t('settings.oauthUsage.tier', { tier: usage.paidTierId }) : '',
	].filter(Boolean);
	const updated = usage.updatedAt
		? new Intl.DateTimeFormat(locale === 'zh-CN' ? 'zh-CN' : 'en-US', {
				month: '2-digit',
				day: '2-digit',
				hour: '2-digit',
				minute: '2-digit',
			}).format(new Date(usage.updatedAt))
		: '';
	return {
		tone: usage.available === false ? 'warn' : 'ok',
		title: t('settings.oauthUsage.remainingTitle'),
		body: parts.join(' · '),
		meta: updated ? t('settings.oauthUsage.updated', { time: updated }) : undefined,
	};
}
