/**
 * 平台提供商模型选择纯逻辑：来源键 / 协议映射 / 发现响应解析 / 搜索与选择操作。
 */
import type { ModelRequestParadigm } from '../types/llmProvider';

/** 发现请求载荷（settings:discoverProviderModels 的 provider 入参） */
export interface OpenClawDiscoverProviderPayload {
	/** 发现目录缓存键（与 IDE 本地提供商隔离） */
	id: string;
	/** 展示名（发现逻辑不使用） */
	displayName: string;
	/** 请求范式 */
	paradigm: ModelRequestParadigm;
	/** 本次拉取使用的 API Key（已保存密钥回退后的值） */
	apiKey: string;
	/** 本次拉取使用的 Base URL */
	baseURL: string;
}

/** 模型发现来源（表单当前填写值） */
export interface OpenClawModelSource {
	/** 当前 Base URL */
	baseUrl: string;
	/** 当前填写的 API Key */
	apiKey: string;
	/** 当前请求协议 */
	apiProtocol: string;
}

/** 模型发现返回的候选模型 */
export interface OpenClawModelCandidate {
	/** 请求模型 id */
	id: string;
	/** 展示名 */
	displayName?: string;
}

/** 下拉选项：拉取结果或用户手动加入的自定义模型 */
export interface OpenClawModelOption extends OpenClawModelCandidate {
	/** 是否不在本次拉取结果中的已选自定义模型 */
	custom: boolean;
}

/** 模型发现响应解析结果 */
export type OpenClawModelDiscoveryResult =
	| { ok: true; models: OpenClawModelCandidate[]; message?: string }
	| { ok: false; error: string };

/**
 * 规范化模型列表：去空白、去空项、去重并保留原顺序
 */
export function normalizeOpenClawModels(values: readonly string[] | undefined): string[] {
	const seen = new Set<string>();
	const normalized: string[] = [];
	for (const value of values ?? []) {
		const model = value.trim();
		if (!model || seen.has(model)) {
			continue;
		}
		seen.add(model);
		normalized.push(model);
	}
	return normalized;
}

/**
 * 构建模型来源键：URL / API Key / 协议任一变化即视为来源变化
 */
export function buildOpenClawModelSourceKey(source: OpenClawModelSource): string {
	return JSON.stringify([
		source.baseUrl.trim().replace(/\/+$/, ''),
		source.apiKey.trim(),
		source.apiProtocol.trim(),
	]);
}

/**
 * 请求协议映射为 IDE 模型发现使用的请求范式
 */
export function resolveOpenClawParadigm(apiProtocol: string): ModelRequestParadigm {
	if (apiProtocol === 'anthropic-messages') {
		return 'anthropic';
	}
	if (apiProtocol === 'google-gemini') {
		return 'gemini';
	}
	return 'openai-compatible';
}

/**
 * API Key 指纹：仅用于隔离不同凭证的模型目录缓存，不可还原明文
 */
function fingerprintOpenClawApiKey(apiKey: string): string {
	let hash = 2166136261;
	for (let index = 0; index < apiKey.length; index += 1) {
		hash ^= apiKey.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0).toString(36);
}

/**
 * 构建发现请求载荷：缓存键含凭证指纹，不同 Key 的模型目录互不共享
 */
export function buildOpenClawDiscoverProvider(input: {
	/** 编辑态账户 id（新增态为空） */
	accountId?: string;
	/** 当前 Base URL */
	baseUrl: string;
	/** 本次拉取使用的 API Key */
	apiKey: string;
	/** 当前请求协议 */
	apiProtocol: string;
}): OpenClawDiscoverProviderPayload {
	return {
		id: `openclaw-form:${input.accountId?.trim() || 'new'}:${fingerprintOpenClawApiKey(input.apiKey)}`,
		displayName: '',
		paradigm: resolveOpenClawParadigm(input.apiProtocol),
		apiKey: input.apiKey,
		baseURL: input.baseUrl.trim(),
	};
}

/**
 * 解析模型发现响应：过滤无效 / 重复条目并保留后端提示
 */
export function parseOpenClawModelDiscoveryResult(raw: unknown): OpenClawModelDiscoveryResult {
	if (typeof raw !== 'object' || raw === null) {
		return { ok: false, error: '' };
	}
	const record = raw as Record<string, unknown>;
	if (record.ok !== true) {
		const message = typeof record.message === 'string' ? record.message.trim() : '';
		const error = typeof record.error === 'string' ? record.error.trim() : '';
		return { ok: false, error: message || error };
	}
	const seen = new Set<string>();
	const models: OpenClawModelCandidate[] = [];
	for (const item of Array.isArray(record.models) ? record.models : []) {
		if (typeof item !== 'object' || item === null) {
			continue;
		}
		const itemRecord = item as Record<string, unknown>;
		const id = typeof itemRecord.id === 'string' ? itemRecord.id.trim() : '';
		if (!id || seen.has(id)) {
			continue;
		}
		seen.add(id);
		const displayName = typeof itemRecord.displayName === 'string' ? itemRecord.displayName.trim() : '';
		models.push(displayName ? { id, displayName } : { id });
	}
	const message = typeof record.message === 'string' ? record.message.trim() : '';
	return message ? { ok: true, models, message } : { ok: true, models };
}

/**
 * 合并下拉选项：拉取列表在前，不在列表中的已选模型按选择顺序追加为自定义项
 */
export function buildOpenClawModelOptions(
	models: readonly OpenClawModelCandidate[],
	selectedIds: readonly string[],
): OpenClawModelOption[] {
	const seen = new Set<string>();
	const options: OpenClawModelOption[] = [];
	for (const model of models) {
		const id = model.id.trim();
		if (!id || seen.has(id)) {
			continue;
		}
		seen.add(id);
		const displayName = model.displayName?.trim();
		options.push({ id, ...(displayName ? { displayName } : {}), custom: false });
	}
	for (const id of normalizeOpenClawModels(selectedIds)) {
		if (seen.has(id)) {
			continue;
		}
		seen.add(id);
		options.push({ id, custom: true });
	}
	return options;
}

/**
 * 按模型 id / 展示名忽略大小写过滤下拉选项
 */
export function filterOpenClawModelOptions(
	options: readonly OpenClawModelOption[],
	query: string,
): OpenClawModelOption[] {
	const keyword = query.trim().toLowerCase();
	if (!keyword) {
		return [...options];
	}
	return options.filter(
		(option) =>
			option.id.toLowerCase().includes(keyword) ||
			(option.displayName ?? '').toLowerCase().includes(keyword),
	);
}

/**
 * 追加自定义模型：去空白、忽略空项与重复项并保留顺序
 */
export function addOpenClawModel(selected: readonly string[], model: string): string[] {
	return normalizeOpenClawModels([...selected, model]);
}

/**
 * 移除已选模型
 */
export function removeOpenClawModel(selected: readonly string[], model: string): string[] {
	return normalizeOpenClawModels(selected).filter((item) => item !== model);
}

/**
 * 多选切换：未选则追加，已选则移除
 */
export function toggleOpenClawModel(selected: readonly string[], model: string): string[] {
	const normalized = normalizeOpenClawModels(selected);
	return normalized.includes(model)
		? removeOpenClawModel(normalized, model)
		: addOpenClawModel(normalized, model);
}
