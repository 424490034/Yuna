/** 模型计价抽屉表单类型与价目转换（provider + 模型 / 加价 / 单模型峰谷） */
import type {
	PeakMode,
	PetModelPrice,
} from '../../../../../../../../../main/utils/petDesktop/petSettings';
import type { PriceCurrency, PriceMarkupMode } from '../../../../../../../../../shared/ide/petPricing';
import {
	normalizeModelKey,
	normalizePriceCurrency,
	normalizeProviderKey,
} from '../../../../../../../../../shared/ide/petPricing';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';

/** 历史价目在模型目录缺失时的回退值前缀 */
export const CUSTOM_MODEL_VALUE_PREFIX = '__custom-model__:';

/** 计价抽屉表单值 */
export type ModelPricingFormValues = {
	/** 提供商目录 id（平台目录为 ocp- 前缀） */
	providerId: string;
	/** 模型目录条目 id / 历史回退值 */
	modelEntryId: string;
	/** 是否允许同模型 id 跨 provider 共用 */
	crossProvider: boolean;
	/** 价目录入币种 */
	currency: PriceCurrency;
	/** 基础四桶单价 */
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	/** 加价模式与数值 */
	markupMode: PriceMarkupMode;
	markupValue: number;
	/** 单模型峰谷模式 */
	peakMode: PeakMode;
	peakMultiplier: number;
	peakInput: number;
	peakOutput: number;
	peakCacheRead: number;
	peakCacheWrite: number;
	/** 高峰时段（start/end 小时，end 不含） */
	peakHours: Array<{ start: number; end: number }>;
};

/** 默认峰谷时段（9-12 / 14-18） */
export const DEFAULT_FORM_PEAK_HOURS: Array<{ start: number; end: number }> = [
	{ start: 9, end: 12 },
	{ start: 14, end: 18 },
];

/** 在提供商目录中按归一化 providerId 查找 */
export function findProviderByKey(
	providers: UserLlmProvider[],
	providerKey: string
): UserLlmProvider | undefined {
	const target = normalizeProviderKey(providerKey);
	return providers.find((provider) => normalizeProviderKey(provider.id) === target);
}

/** 过滤某提供商下的模型条目 */
export function modelsOfProvider(
	entries: UserModelEntry[],
	providerId: string | undefined
): UserModelEntry[] {
	if (!providerId) {
		return [];
	}
	return entries.filter((entry) => entry.providerId === providerId);
}

/** 按归一化模型 id 在提供商下查找模型条目 */
export function findModelEntryByKey(
	entries: UserModelEntry[],
	providerId: string | undefined,
	modelKey: string
): UserModelEntry | undefined {
	const target = normalizeModelKey(modelKey);
	return modelsOfProvider(entries, providerId).find(
		(entry) => normalizeModelKey(entry.requestName) === target
	);
}

/** 历史价目转换为抽屉表单值；目录缺失时回退到已存 provider/model 文案 */
export function buildFormValues(
	initial: PetModelPrice | null,
	providers: UserLlmProvider[],
	entries: UserModelEntry[]
): ModelPricingFormValues {
	const provider = initial ? findProviderByKey(providers, initial.providerId) : providers[0];
	const providerId = provider?.id ?? initial?.providerId ?? '';
	const entry = initial ? findModelEntryByKey(entries, providerId, initial.modelId) : modelsOfProvider(entries, providerId)[0];
	const modelEntryId = entry
		? entry.id
		: initial
			? `${CUSTOM_MODEL_VALUE_PREFIX}${initial.modelId}`
			: modelsOfProvider(entries, providerId)[0]?.id ?? '';
	return {
		providerId,
		modelEntryId,
		crossProvider: initial?.crossProvider !== false,
		currency: normalizePriceCurrency(initial?.currency),
		input: initial?.input ?? 0,
		output: initial?.output ?? 0,
		cacheRead: initial?.cacheRead ?? 0,
		cacheWrite: initial?.cacheWrite ?? 0,
		markupMode: initial?.markupMode ?? 'none',
		markupValue: initial?.markupValue ?? 0,
		peakMode: initial?.peakMode ?? 'off',
		peakMultiplier: initial?.peakMultiplier ?? 2,
		peakInput: initial?.peakInput ?? initial?.input ?? 0,
		peakOutput: initial?.peakOutput ?? initial?.output ?? 0,
		peakCacheRead: initial?.peakCacheRead ?? initial?.cacheRead ?? 0,
		peakCacheWrite: initial?.peakCacheWrite ?? initial?.cacheWrite ?? 0,
		peakHours: initial?.peakHours?.length ? initial.peakHours : DEFAULT_FORM_PEAK_HOURS,
	};
}

/** 表单值转换为价目；无法解析 provider/model 时返回 null */
export function buildPriceFromForm(
	values: ModelPricingFormValues,
	initial: PetModelPrice | null,
	providers: UserLlmProvider[],
	entries: UserModelEntry[]
): PetModelPrice | null {
	const provider = providers.find((item) => item.id === values.providerId);
	const providerKey = normalizeProviderKey(provider?.id ?? values.providerId);
	if (!providerKey) {
		return null;
	}
	const entry = entries.find((item) => item.id === values.modelEntryId);
	const modelEntryId = values.modelEntryId ?? '';
	const fallbackModelId = modelEntryId.startsWith(CUSTOM_MODEL_VALUE_PREFIX)
		? modelEntryId.slice(CUSTOM_MODEL_VALUE_PREFIX.length)
		: '';
	// info 目录缺失时仅允许沿用原配置的模型；切换 provider 后必须重新选择模型
	const keptModelId =
		initial && normalizeProviderKey(values.providerId) === initial.providerId
			? initial.modelId
			: '';
	const modelId = entry
		? normalizeModelKey(entry.requestName)
		: normalizeModelKey(fallbackModelId || keptModelId);
	if (!modelId) {
		return null;
	}
	const providerLabel = provider?.displayName?.trim() || initial?.providerLabel;
	const modelLabel =
		entry?.displayName?.trim() || entry?.requestName?.trim() || initial?.modelLabel;
	const peakHours = (values.peakHours ?? [])
		.filter((seg) => seg.end > seg.start && seg.end <= 24)
		.map((seg) => ({ start: seg.start, end: seg.end }));
	return {
		currency: normalizePriceCurrency(values.currency),
		providerId: providerKey,
		...(providerLabel ? { providerLabel } : {}),
		modelId,
		...(modelLabel ? { modelLabel } : {}),
		crossProvider: values.crossProvider !== false,
		markupMode: values.markupMode ?? 'none',
		markupValue: Math.max(0, Number(values.markupValue) || 0),
		input: Math.max(0, Number(values.input) || 0),
		output: Math.max(0, Number(values.output) || 0),
		cacheRead: Math.max(0, Number(values.cacheRead) || 0),
		cacheWrite: Math.max(0, Number(values.cacheWrite) || 0),
		peakMode: values.peakMode ?? 'off',
		...(values.peakMode === 'multiplier'
			? { peakMultiplier: Math.max(1, Number(values.peakMultiplier) || 1) }
			: {}),
		...(values.peakMode === 'explicit'
			? {
					peakInput: Math.max(0, Number(values.peakInput) || 0),
					peakOutput: Math.max(0, Number(values.peakOutput) || 0),
					peakCacheRead: Math.max(0, Number(values.peakCacheRead) || 0),
					peakCacheWrite: Math.max(0, Number(values.peakCacheWrite) || 0),
				}
			: {}),
		...(peakHours.length > 0 ? { peakHours } : {}),
	};
}
