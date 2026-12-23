/**
 * 平台提供商模型选择状态文案：按加载 / 失败 / 来源变更 / 提示 / 已拉取数量优先级解析。
 */
import type { TFunction } from '../../i18n';
import type {
	OpenClawModelDiscoveryError,
	UseOpenClawModelDiscoveryResult,
} from '../../hooks/useOpenClawModelDiscovery';

/** 状态行文案与语气 */
export interface OpenClawModelPickerStatus {
	/** 已格式化文案 */
	text: string;
	/** 语气（控制颜色） */
	tone: 'info' | 'warn' | 'error';
}

/** 把模型发现失败信息映射为当前语言文案 */
function formatDiscoveryError(t: TFunction, error: OpenClawModelDiscoveryError): string {
	switch (error.kind) {
		case 'missing-url':
			return t('settings.openclawModelPickerMissingUrl');
		case 'missing-key':
			return t('settings.openclawModelPickerMissingKey');
		case 'saved-key-unavailable':
			return t('settings.openclawModelPickerSavedKeyUnavailable');
		case 'unavailable':
			return t('settings.openclawModelPickerUnavailable');
		default:
			return t('settings.openclawModelPickerRequestFailed', { detail: error.detail?.trim() || '-' });
	}
}

/**
 * 解析模型发现状态行：加载中 > 失败 > 来源变更 > 后端提示 > 已拉取数量
 */
export function resolveOpenClawModelPickerStatus(
	t: TFunction,
	discovery: UseOpenClawModelDiscoveryResult,
): OpenClawModelPickerStatus | null {
	if (discovery.loading) {
		return { text: t('settings.openclawModelPickerLoading'), tone: 'info' };
	}
	if (discovery.error) {
		return { text: formatDiscoveryError(t, discovery.error), tone: 'error' };
	}
	if (discovery.stale) {
		return { text: t('settings.openclawModelPickerStale'), tone: 'warn' };
	}
	if (discovery.notice) {
		return { text: discovery.notice, tone: 'info' };
	}
	if (discovery.loaded && discovery.models.length > 0) {
		return {
			text: t('settings.openclawModelPickerLoaded', { count: discovery.models.length }),
			tone: 'info',
		};
	}
	return null;
}
