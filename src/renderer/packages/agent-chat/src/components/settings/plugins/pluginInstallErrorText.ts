/**
 * pluginInstallErrorText — 安装失败原因转可读文案
 *
 * 后端以稳定错误码返回，前端优先映射为本地化说明；未知错误保留原文便于排查。
 */
import type { TFunction } from '../../../i18n';

/** 错误码 → i18n key */
const ERROR_MESSAGE_KEYS: Record<string, string> = {
	'install-cancelled': 'settings.plugins.error.cancelled',
	'plugin-signature-missing': 'settings.plugins.error.signatureMissing',
	'plugin-signature-untrusted': 'settings.plugins.error.signatureUntrusted',
	'plugin-signature-invalid': 'settings.plugins.error.signatureInvalid',
	'plugin-integrity-hash-mismatch': 'settings.plugins.error.hashMismatch',
	'plugin-integrity-spec-invalid': 'settings.plugins.error.integrityInvalid',
	'project-scope-requires-workspace': 'settings.plugins.error.projectScope',
	'plugin-source-not-found': 'settings.plugins.error.sourceNotFound',
	'marketplace-not-found': 'settings.plugins.error.marketplaceNotFound',
	'marketplace-manifest-unreadable': 'settings.plugins.error.marketplaceUnreadable',
	'plugin-not-in-marketplace': 'settings.plugins.error.pluginNotInMarketplace',
	'install-job-not-running': 'settings.plugins.error.jobNotRunning',
	'plugin-install-job-provider-not-configured': 'settings.plugins.error.jobUnavailable',
	// info 官方 not-bundle 同义码：包下载成功但未声明 dsh.bundle/任一插件形态清单
	'not-a-plugin-package': 'settings.plugins.error.notAPluginPackage',
};

/** 不兼容错误码前缀（后接宿主缺失的服务键，逗号分隔） */
const INCOMPATIBLE_SERVICES_PREFIX = 'incompatible-services:';

/**
 * 把安装错误转为本地化文案。
 * @param error 后端错误码或原始错误文本
 * @param t 翻译函数
 * @returns 可读文案（未知错误回退原文）
 */
export function describePluginInstallError(error: string | undefined, t: TFunction): string {
	const trimmed = (error ?? '').trim();
	if (!trimmed) {
		return t('settings.plugins.error.unknown');
	}
	// info 依赖不兼容：错误码后携带宿主缺失的服务键，逐项展示便于用户判断
	if (trimmed.startsWith(INCOMPATIBLE_SERVICES_PREFIX)) {
		const detail = trimmed.slice(INCOMPATIBLE_SERVICES_PREFIX.length).trim();
		return t('settings.plugins.error.incompatibleServices', { detail });
	}
	const key = ERROR_MESSAGE_KEYS[trimmed];
	if (key) {
		return t(key);
	}
	// info 网络/克隆类错误统一提示检查网络与代理
	if (/fetch|network|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|clone/i.test(trimmed)) {
		return t('settings.plugins.error.network', { detail: trimmed });
	}
	return trimmed;
}
