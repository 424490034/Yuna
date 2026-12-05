/**
 * Harness 模型编辑能力：与 IDE 设置同源（models 域思考档位 / 更大上下文 / 多模态）
 * 读取走 settings:get 快照（useHarnessComposerEnv），写入走 settings:set 一级合并
 * 本地乐观更新保证开关即时回显；设置广播后由 env 重拉快照收敛
 */
import { useCallback, useEffect, useState } from 'react';
import type { ModelPickerOptionsCapability } from '../../yuna/components/panel/ModelPickerPopover';
import { coerceThinkingLevel, type ThinkingLevel } from '../../yuna/types/ipcTypes';
import type { HarnessComposerEnv } from './useHarnessComposerEnv';

/** 直接写入 models 域单键（settings:set 一级合并，未携带子键保留旧值） */
function writeModelsModelsKey(
	shell: Window['yunaShell'],
	key: string,
	value: Record<string, unknown>,
): void {
	if (!shell) {
		return;
	}
	void shell
		.invoke('settings:set', { models: { [key]: value } })
		.catch(() => undefined);
}

/** Hook：装配模型编辑六方法（思考档位 / 更大上下文 / 多模态） */
export function useHarnessModelOptions(env: HarnessComposerEnv): ModelPickerOptionsCapability {
	/** shell 引用（每次渲染读取，保持回调依赖稳定） */
	const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
	/** 思考档位本地镜像（乐观更新；env 快照变化时以设置为准收敛） */
	const [thinking, setThinking] = useState<Record<string, ThinkingLevel>>({});
	/** 更大上下文本地镜像 */
	const [maxContext, setMaxContext] = useState<Record<string, boolean>>({});

	// info env 快照变化时重置本地镜像（快照是唯一权威来源，广播延迟仅作用于两次写入之间）
	useEffect(() => {
		setThinking(env.thinkingByModelId);
	}, [env.thinkingByModelId]);
	useEffect(() => {
		setMaxContext(env.maxContextByModelId);
	}, [env.maxContextByModelId]);

	/** 写入思考档位：整表合并后写入，避免覆盖其余模型档位 */
	const onThinkingLevelChange = useCallback(
		(modelId: string, level: ThinkingLevel) => {
			const next = { ...thinking, [modelId]: level };
			setThinking(next);
			writeModelsModelsKey(shell, 'thinkingByModelId', next);
		},
		[thinking, shell],
	);

	/** 读取思考档位（未配置缺省 high，与 IDE 选择器一致） */
	const getThinkingLevel = useCallback(
		(modelId: string): ThinkingLevel => coerceThinkingLevel(thinking[modelId]),
		[thinking],
	);

	/** 切换更大上下文：整表合并后写入 */
	const onMaxContextChange = useCallback(
		(modelId: string, on: boolean) => {
			const next = { ...maxContext, [modelId]: on };
			setMaxContext(next);
			writeModelsModelsKey(shell, 'maxContextByModelId', next);
		},
		[maxContext, shell],
	);

	/** 读取更大上下文开关（未配置缺省关闭） */
	const getMaxContext = useCallback(
		(modelId: string): boolean => maxContext[modelId] === true,
		[maxContext],
	);

	/** 切换多模态：整表合并后写入 */
	const onMultimodalChange = useCallback(
		(modelId: string, on: boolean) => {
			const next = { ...env.multimodalByModelId, [modelId]: on };
			writeModelsModelsKey(shell, 'multimodalByModelId', next);
		},
		[env.multimodalByModelId, shell],
	);

	/** 读取多模态开关：显式开关优先，否则回落条目视觉能力（与 IDE 视觉判定同语义） */
	const getMultimodal = useCallback(
		(modelId: string): boolean =>
			env.multimodalByModelId[modelId] === true ||
			env.modelEntries.find((entry) => entry.id === modelId)?.supportsVision === true,
		[env.multimodalByModelId, env.modelEntries],
	);

	return {
		getThinkingLevel,
		onThinkingLevelChange,
		getMaxContext,
		onMaxContextChange,
		getMultimodal,
		onMultimodalChange,
	};
}
