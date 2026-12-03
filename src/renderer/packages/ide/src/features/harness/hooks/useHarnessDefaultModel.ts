/**
 * Harness 默认模型：superagent GET models 目录 + GET settings 读取执行组 defaultModel
 * 目录与 IDE 设置同源兜底：GET models 为空/不可达时回落 IDE settings models.entries（enabledIds 过滤）
 * 选中态继承 IDE 全局 defaultModel（执行组未设置时）；保存经 PUT settings/execution（乐观锁合并既有块）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { callSuperAgent } from '../apis/superAgentClient';

/** 目录条目（目录 + IDE 设置合并后的展示视图） */
export interface HarnessModelItem {
	/** 模型 id */
	id: string;
	/** 展示名（displayName / requestName / id） */
	label: string;
	/** 请求名（模型调用名） */
	requestName: string;
	/** 所属提供商 id */
	providerId: string;
	/** 提供商展示名 */
	providerLabel: string;
	/** 上下文窗口 tokens（0=未知） */
	contextWindow: number;
	/** 是否支持视觉输入 */
	supportsVision: boolean;
}

/** Hook 返回值 */
export interface HarnessDefaultModelState {
	/** 可选模型目录（空目录时胶囊禁用） */
	items: HarnessModelItem[];
	/** 当前默认模型 id（空串=未设置） */
	defaultModel: string;
	/** 保存中 */
	saving: boolean;
	/** 最近一次错误文案 */
	error: string | null;
	/** 选择模型（保存到执行组设置） */
	selectModel: (modelId: string) => Promise<void>;
	/** 手动重拉目录与设置 */
	refresh: () => void;
}

/** IDE 设置快照中与本 hook 相关的最小形状 */
interface IdeSettingsSnapshot {
	/** 全局默认模型（根级 defaultModel） */
	defaultModel?: unknown;
	/** models 域（条目 / 启用集 / 提供商） */
	models?: {
		entries?: unknown;
		enabledIds?: unknown;
		providers?: unknown;
	} | undefined;
}

/** 把 enabledIds 宽松归一为字符串集合（缺省时返回 null 表示不过滤） */
function normalizeEnabledIds(raw: unknown): Set<string> | null {
	if (!Array.isArray(raw)) {
		return null;
	}
	const out = new Set<string>();
	for (const item of raw) {
		if (typeof item === 'string' && item) {
			out.add(item);
		}
	}
	return out;
}

/** 把 providers 宽松归一为 id → 展示名映射 */
function normalizeProviderLabels(raw: unknown): Record<string, string> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const out: Record<string, string> = {};
	for (const item of raw as unknown[]) {
		if (!item || typeof item !== 'object') {
			continue;
		}
		const record = item as Record<string, unknown>;
		const id = typeof record.id === 'string' ? record.id : '';
		const name = typeof record.displayName === 'string' ? record.displayName : '';
		if (id && name) {
			out[id] = name;
		}
	}
	return out;
}

/** Hook：默认模型目录与设置读写 */
export function useHarnessDefaultModel(): HarnessDefaultModelState {
	/** 模型目录 */
	const [items, setItems] = useState<HarnessModelItem[]>([]);
	/** 当前默认模型 id */
	const [defaultModel, setDefaultModel] = useState('');
	/** 保存中 */
	const [saving, setSaving] = useState(false);
	/** 错误文案 */
	const [error, setError] = useState<string | null>(null);
	/** 拉取序号（丢弃过期响应） */
	const seqRef = useRef(0);
	/** shell 引用（每次渲染读取，保持回调依赖稳定） */
	const shell = typeof window === 'undefined' ? undefined : window.yunaShell;

	/** 重拉目录与设置 */
	const refresh = useCallback(() => {
		const seq = seqRef.current + 1;
		seqRef.current = seq;
		void (async () => {
			try {
				const [catalog, settings, ideSettings] = await Promise.all([
					callSuperAgent('GET models'),
					callSuperAgent('GET settings'),
					shell
						? (shell.invoke('settings:get') as Promise<IdeSettingsSnapshot | undefined>).catch(
								() => undefined,
							)
						: Promise.resolve(undefined),
				]);
				if (seq !== seqRef.current) {
					return;
				}
				// info IDE 设置兜底目录：entries 按 enabledIds 过滤（IDE 模型选择器同一语义）
				const models = ideSettings?.models;
				const entries = Array.isArray(models?.entries) ? (models?.entries as unknown[]) : [];
				const enabled = normalizeEnabledIds(models?.enabledIds);
				const providerLabels = normalizeProviderLabels(models?.providers);
				/** 条目视图（保持 entries 原始顺序） */
				const merged: HarnessModelItem[] = [];
				const ids = new Set<string>();
				for (const entry of entries) {
					if (!entry || typeof entry !== 'object') {
						continue;
					}
					const record = entry as Record<string, unknown>;
					const id = typeof record.id === 'string' ? record.id.trim() : '';
					if (!id || (enabled ? !enabled.has(id) : false) || ids.has(id)) {
						continue;
					}
					ids.add(id);
					merged.push({
						id,
						label:
							(typeof record.displayName === 'string' && record.displayName.trim()) ||
							(typeof record.requestName === 'string' && record.requestName.trim()) ||
							id,
						requestName: typeof record.requestName === 'string' ? record.requestName : '',
						providerId: typeof record.providerId === 'string' ? record.providerId : '',
						providerLabel: providerLabels[typeof record.providerId === 'string' ? record.providerId : ''] ?? '',
						contextWindow:
							typeof record.contextWindowTokens === 'number' && record.contextWindowTokens > 0
								? record.contextWindowTokens
								: 0,
						supportsVision: record.supportsVision === true,
					});
				}
				// info superagent 目录并入：同 id 覆盖展示信息，新 id 追加（目录以两处数据的并集呈现）
				for (const item of catalog.items ?? []) {
					const existing = merged.find((entry) => entry.id === item.id);
					if (existing) {
						if (item.label) {
							existing.label = item.label;
						}
						if (item.contextWindow > 0 && existing.contextWindow === 0) {
							existing.contextWindow = item.contextWindow;
						}
						continue;
					}
					merged.push({
						id: item.id,
						label: item.label || item.id,
						requestName: '',
						providerId: '',
						providerLabel: '',
						contextWindow: item.contextWindow ?? 0,
						supportsVision: false,
					});
				}
				setItems(merged);
				// info 选中态：执行组 defaultModel 优先，未设置时继承 IDE 全局 defaultModel（命中目录才生效）
				const execution = settings.groups?.find((group) => group.group === 'execution');
				const current = execution?.fields.find((field) => field.key === 'defaultModel')?.value;
				const harnessModel = typeof current === 'string' ? current : '';
				if (harnessModel) {
					setDefaultModel(harnessModel);
				} else {
					const ideModel =
						typeof ideSettings?.defaultModel === 'string' ? ideSettings.defaultModel : '';
					setDefaultModel(ideModel && ids.has(ideModel) ? ideModel : '');
				}
				setError(null);
			} catch (err) {
				if (seq !== seqRef.current) {
					return;
				}
				setError(err instanceof Error ? err.message : String(err));
			}
		})();
	}, [shell]);

	// info 挂载拉取一次；IDE 设置域变更广播后重拉（模型增删/全局默认模型变更即时跟随）
	useEffect(() => {
		refresh();
		const unsubscribe = shell?.subscribeSettingsChanged?.(() => {
			refresh();
		});
		return () => {
			unsubscribe?.();
		};
	}, [refresh, shell]);

	/** 选择模型：先取最新执行组设置（并发安全），合并字段后整块保存 */
	const selectModel = useCallback(
		async (modelId: string) => {
			if (saving) {
				return;
			}
			setSaving(true);
			setError(null);
			try {
				// info 保存前重读设置：其他入口（IDE 设置页/脚本）可能已推进 revision
				const settings = await callSuperAgent('GET settings');
				const execution = settings.groups?.find((group) => group.group === 'execution');
				const currentBlock = execution
					? Object.fromEntries(execution.fields.map((field) => [field.key, field.value]))
					: {};
				const nextValue = { ...currentBlock, defaultModel: modelId };
				await callSuperAgent('PUT settings/:block', {
					params: { block: 'execution' },
					body: { value: nextValue, revision: settings.revision },
				});
				setDefaultModel(modelId);
			} catch (err) {
				setError(err instanceof Error ? err.message : String(err));
			} finally {
				setSaving(false);
			}
		},
		[saving],
	);

	return { items, defaultModel, saving, error, selectModel, refresh };
}
