import { useEffect, useState } from 'react';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import { operationFromRef } from './mergeLabels';
import type { MergeStageInfo, Shell } from './types';

/** git:mergeStages 响应契约 */
interface MergeStagesResponse {
	ok?: boolean;
	error?: string;
	base?: string;
	ours?: string;
	theirs?: string;
	baseLabel?: string;
	oursLabel?: string;
	theirsLabel?: string;
	operation?: string;
	hasBase?: boolean;
	hasOurs?: boolean;
	hasTheirs?: boolean;
}

/** git:mergeInfo 兼容响应契约（旧后端回退） */
interface MergeInfoResponse {
	ok?: boolean;
	error?: string;
	baseRef?: string;
	oursRef?: string;
	theirsRef?: string;
	baseContent?: string;
	oursContent?: string;
	theirsContent?: string;
	theirs?: string;
}

/** 合并阶段加载入参 */
interface UseMergeStagesOptions {
	/** 渲染进程 shell 桥 */
	shell: Shell | undefined;
	/** 目标仓库根键 */
	rootKey: string;
	/** 冲突文件工作区相对路径 */
	relPath: string;
	/** 传入 ref（分支名/提交） */
	theirs?: string;
	/** 翻译函数 */
	t: TFunction;
}

/** 合并阶段加载结果 */
interface MergeStagesState {
	/** 三方阶段与标签；加载中或失败为 null */
	session: MergeStageInfo | null;
	/** 是否加载中 */
	loading: boolean;
	/** 加载或操作错误文本 */
	error: string;
	/** 写回错误文本 */
	setError: (value: string) => void;
}

/** 将 git:mergeStages 响应收窄为会话信息 */
function fromStages(resp: MergeStagesResponse): MergeStageInfo {
	return {
		base: resp.base ?? '',
		ours: resp.ours ?? '',
		theirs: resp.theirs ?? '',
		baseLabel: resp.baseLabel ?? '',
		oursLabel: resp.oursLabel ?? '',
		theirsLabel: resp.theirsLabel ?? '',
		operation: resp.operation ?? '',
		hasBase: resp.hasBase === true,
		hasOurs: resp.hasOurs === true,
		hasTheirs: resp.hasTheirs === true,
	};
}

/** 将 git:mergeInfo 响应收窄为会话信息 */
function fromMergeInfo(resp: MergeInfoResponse): MergeStageInfo {
	return {
		base: resp.baseContent ?? '',
		ours: resp.oursContent ?? '',
		theirs: resp.theirsContent ?? '',
		baseLabel: resp.baseRef ?? '',
		oursLabel: resp.oursRef ?? '',
		theirsLabel: resp.theirsRef ?? '',
		operation: operationFromRef(resp.theirsRef ?? ''),
		hasBase: Boolean(resp.baseRef),
		hasOurs: Boolean(resp.oursRef),
		hasTheirs: Boolean(resp.theirsRef),
	};
}

/** 优先读取索引阶段，缺失时回退到 mergeInfo 的三方引用读取 */
async function loadStages(
	shell: Shell,
	rootKey: string,
	relPath: string,
	theirs: string | undefined,
): Promise<MergeStageInfo | null> {
	const stage = (await shell.invoke('git:mergeStages', { rel: relPath }, rootKey)) as MergeStagesResponse;
	if (stage?.ok && (stage.hasBase || stage.hasOurs || stage.hasTheirs)) {
		return fromStages(stage);
	}
	const info = (await shell.invoke('git:mergeInfo', { relPath, theirs, rootKey })) as MergeInfoResponse;
	return info?.ok ? fromMergeInfo(info) : null;
}

/** 加载冲突文件三方阶段；根或路径变化时重取 */
export function useMergeStages({ shell, rootKey, relPath, theirs, t }: UseMergeStagesOptions): MergeStagesState {
	const [session, setSession] = useState<MergeStageInfo | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState('');

	// info 阶段加载：git:mergeStages 优先，未注册或阶段缺失时回退 mergeInfo
	useEffect(() => {
		let disposed = false;
		if (!shell) {
			setLoading(false);
			return;
		}
		setLoading(true);
		setError('');
		setSession(null);
		void (async () => {
			try {
				const info = await loadStages(shell, rootKey, relPath, theirs);
				if (disposed) {
					return;
				}
				if (!info) {
					setError(t('app.commitGenericError'));
				} else {
					setSession(info);
				}
			} catch (errorValue) {
				if (!disposed) {
					setError(errorValue instanceof Error ? errorValue.message : String(errorValue));
				}
			} finally {
				if (!disposed) {
					setLoading(false);
				}
			}
		})();
		return () => {
			disposed = true;
		};
	}, [shell, rootKey, relPath, theirs, t]);

	return { session, loading, error, setError };
}
