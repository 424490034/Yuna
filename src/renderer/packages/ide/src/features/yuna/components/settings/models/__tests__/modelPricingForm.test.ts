/** 模型计价抽屉表单：目录映射、provider 归一化、加价与单模型峰谷转换 */
import type { PetModelPrice } from '../../../../../../../../agent-chat/src/vendor/main/utils/petDesktop/petSettings';
import type { UserLlmProvider, UserModelEntry } from '../../../../../../../../agent-chat/src/utils/modelCatalog';
import { buildFormValues, buildPriceFromForm } from '../../../../../../../../agent-chat/src/components/settings/models/modelPricingForm';

/** 提供商夹具（平台目录 id 带 ocp- 前缀） */
const providers: UserLlmProvider[] = [
	{ id: 'ocp-acct', displayName: 'Acme', paradigm: 'openai-compatible' },
];
/** 模型条目夹具（复合请求名） */
const entries: UserModelEntry[] = [
	{ id: 'entry-1', providerId: 'ocp-acct', displayName: 'GPT-X', requestName: 'acme/gpt-x' },
];

/** 历史价目夹具 */
const initial: PetModelPrice = {
	currency: 'USD',
	providerId: 'acct',
	providerLabel: 'Acme',
	modelId: 'gpt-x',
	modelLabel: 'GPT-X',
	crossProvider: false,
	markupMode: 'percent',
	markupValue: 10,
	input: 1,
	output: 2,
	cacheRead: 0.1,
	cacheWrite: 0.5,
	peakMode: 'multiplier',
	peakMultiplier: 2,
	peakHours: [{ start: 9, end: 12 }],
};

it('已有价目可映射到 provider + 模型目录并保留加价/峰谷', () => {
	const values = buildFormValues(initial, providers, entries);
	expect(values.providerId).toBe('ocp-acct');
	expect(values.modelEntryId).toBe('entry-1');
	expect(values.crossProvider).toBe(false);
	expect(values.currency).toBe('USD');
	expect(values.markupMode).toBe('percent');
	expect(values.markupValue).toBe(10);
	expect(values.peakMode).toBe('multiplier');
	expect(values.peakMultiplier).toBe(2);
	expect(values.peakHours).toEqual([{ start: 9, end: 12 }]);
});

it('提交时 provider 去 ocp-、模型取复合 id 最后一段', () => {
	const values = buildFormValues(initial, providers, entries);
	const price = buildPriceFromForm(values, initial, providers, entries);
	expect(price?.providerId).toBe('acct');
	expect(price?.modelId).toBe('gpt-x');
	expect(price?.providerLabel).toBe('Acme');
	expect(price?.modelLabel).toBe('GPT-X');
	expect(price?.crossProvider).toBe(false);
	expect(price?.currency).toBe('USD');
	expect(price?.markupMode).toBe('percent');
	expect(price?.markupValue).toBe(10);
	expect(price?.peakMode).toBe('multiplier');
	expect(price?.peakMultiplier).toBe(2);
	expect(price?.peakHours).toEqual([{ start: 9, end: 12 }]);
});

it('价目币种可切换为人民币', () => {
	const values = { ...buildFormValues(initial, providers, entries), currency: 'CNY' as const };
	const price = buildPriceFromForm(values, initial, providers, entries);
	expect(price?.currency).toBe('CNY');
});

it('显式峰谷只写入四个高峰桶', () => {
	const values = {
		...buildFormValues(initial, providers, entries),
		peakMode: 'explicit' as const,
		peakInput: 3,
		peakOutput: 6,
		peakCacheRead: 0.3,
		peakCacheWrite: 1,
	};
	const price = buildPriceFromForm(values, initial, providers, entries);
	expect(price?.peakInput).toBe(3);
	expect(price?.peakOutput).toBe(6);
	expect(price?.peakCacheRead).toBe(0.3);
	expect(price?.peakCacheWrite).toBe(1);
	expect(price?.peakMultiplier).toBeUndefined();
});

it('目录缺失的历史模型回退为自定义值', () => {
	const missing = { ...initial, modelId: 'legacy-model' };
	const values = buildFormValues(missing, providers, entries);
	expect(values.modelEntryId).toBe('__custom-model__:legacy-model');
	const price = buildPriceFromForm(values, missing, providers, entries);
	expect(price?.modelId).toBe('legacy-model');
});
