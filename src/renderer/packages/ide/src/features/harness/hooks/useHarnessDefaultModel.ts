/**
 * Harness 默认模型：superagent GET models 目录 + GET settings 读取执行组 defaultModel
 * 保存经 PUT settings/execution（乐观锁合并既有块），执行器派工时消费
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { callSuperAgent } from '../apis/superAgentClient';
import type { ModelCatalogDto } from '../../../../../../../shared/ide/superagent/dto';

/** 目录条目（透传契约 DTO） */
export type HarnessModelItem = ModelCatalogDto['items'][number];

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

	/** 重拉目录与设置 */
	const refresh = useCallback(() => {
		const seq = seqRef.current + 1;
		seqRef.current = seq;
		void (async () => {
			try {
				const [catalog, settings] = await Promise.all([
					callSuperAgent('GET models'),
					callSuperAgent('GET settings'),
				]);
				if (seq !== seqRef.current) {
					return;
				}
				setItems(catalog.items ?? []);
				const execution = settings.groups?.find((group) => group.group === 'execution');
				const current = execution?.fields.find((field) => field.key === 'defaultModel')?.value;
				setDefaultModel(typeof current === 'string' ? current : '');
				setError(null);
			} catch (err) {
				if (seq !== seqRef.current) {
					return;
				}
				setError(err instanceof Error ? err.message : String(err));
			}
		})();
	}, []);

	// info 挂载拉取一次；保存成功后由 selectModel 内部再拉，不做轮询
	useEffect(() => {
		refresh();
	}, [refresh]);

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
