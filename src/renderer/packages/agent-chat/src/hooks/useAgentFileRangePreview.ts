import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentFilePreviewState } from './useAgentFileReview';

/** 单次续读请求的字节数（与主进程缺省窗口一致，控制单次 JSON 载荷） */
export const AGENT_FILE_PREVIEW_RANGE_CHUNK_BYTES = 256 * 1024;

/** fs:readFileRange 响应形状（仅声明消费端会用到的字段） */
type RangeReadResponse = {
	ok?: boolean;
	error?: string;
	content?: string;
	encoding?: string;
	offset?: number;
	bytesRead?: number;
	totalBytes?: number;
	size?: number;
	truncated?: boolean;
	capped?: boolean;
	binary?: boolean;
	canReadText?: boolean;
	nextOffset?: number;
};

type Params = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 当前 Agent 侧栏文件预览状态（首窗口由 fs:readTextPreview 提供） */
	preview: AgentFilePreviewState | null;
};

/** 大文本续读 hook 返回值（供预览面板渲染续读状态与触发续读） */
export type AgentFileRangePreview = {
	/** 首窗口内容 + 已续读内容 */
	content: string;
	/** 是否还有未加载字节（仍有更多内容可续读） */
	hasMore: boolean;
	/** 续读请求进行中 */
	loadingMore: boolean;
	/** 续读失败信息（保留已加载内容，可重试） */
	rangeError: string | null;
	/** 续读过程中检测到二进制内容 */
	binaryDetected: boolean;
	/** 触发一次续读（滚动到底部或点击加载更多） */
	loadMore: () => void;
};

/**
 * 大文本按字节区间续读：首窗口（fs:readTextPreview）被截断时，
 * 按 nextOffset 链式调用 fs:readFileRange 追加内容，避免整文件一次性进入 renderer。
 * 小文件（未截断）保持原预览路径，不产生额外请求；续读失败保留首窗口内容用于回退。
 */
export function useAgentFileRangePreview({ shell, preview }: Params): AgentFileRangePreview {
	/** 首窗口之后追加的文本 */
	const [extraContent, setExtraContent] = useState('');
	/** 下一次续读的起始字节偏移（驱动渲染） */
	const [nextOffset, setNextOffset] = useState(0);
	/** 续读进行中 */
	const [loadingMore, setLoadingMore] = useState(false);
	/** 续读失败信息 */
	const [rangeError, setRangeError] = useState<string | null>(null);
	/** 续读命中二进制 */
	const [binaryDetected, setBinaryDetected] = useState(false);
	/** 已无可续读字节 */
	const [exhausted, setExhausted] = useState(false);

	/** 请求序号：新预览/卸载时递增以丢弃过期响应 */
	const requestRef = useRef(0);
	/** 续读游标（异步闭包读取，避免状态滞后） */
	const nextOffsetRef = useRef(0);
	/** 同步防重入标记（续读进行中） */
	const loadingRef = useRef(false);
	/** 同步终止标记（已到末尾或命中二进制） */
	const stoppedRef = useRef(false);

	/** 文件总字节数（fileSize 为兼容字段回退） */
	const totalBytes = preview?.totalBytes ?? preview?.fileSize ?? 0;
	/** 是否进入分块续读：仅纯文本且首窗口被截断时启用（diff 预览保持原样） */
	const rangeEnabled = Boolean(
		shell &&
			preview &&
			!preview.loading &&
			!preview.readError &&
			!preview.isBinary &&
			!preview.unsupportedReason &&
			preview.truncated === true &&
			typeof preview.nextOffset === 'number' &&
			preview.nextOffset < totalBytes &&
			!String(preview.diff ?? '').trim()
	);

	// info 新预览（会话序号/路径变化）重置续读状态，并递增请求序号使在途响应失效
	useEffect(() => {
		requestRef.current += 1;
		loadingRef.current = false;
		stoppedRef.current = false;
		nextOffsetRef.current = preview?.nextOffset ?? 0;
		setExtraContent('');
		setNextOffset(preview?.nextOffset ?? 0);
		setLoadingMore(false);
		setRangeError(null);
		setBinaryDetected(false);
		setExhausted(false);
	}, [preview?.previewToken, preview?.relPath, preview?.nextOffset]);

	// info 卸载时递增请求序号：在途响应回到渲染层后因序号不匹配被丢弃
	useEffect(() => {
		return () => {
			requestRef.current += 1;
		};
	}, []);

	/** 触发一次续读 */
	const loadMore = useCallback(() => {
		if (!rangeEnabled || !shell || !preview) {
			return;
		}
		if (loadingRef.current || stoppedRef.current) {
			return;
		}
		const offset = nextOffsetRef.current;
		if (offset >= totalBytes) {
			stoppedRef.current = true;
			setExhausted(true);
			return;
		}
		const requestId = ++requestRef.current;
		loadingRef.current = true;
		setLoadingMore(true);
		setRangeError(null);
		// info 归属根透传：参考项目/工作区外文件续读沿用首窗口的 rootKey
		void (async () => {
			try {
				const response = (await shell.invoke('fs:readFileRange', preview.relPath, {
					offset,
					length: AGENT_FILE_PREVIEW_RANGE_CHUNK_BYTES,
					...(preview.rootKey ? { rootKey: preview.rootKey } : {}),
				})) as RangeReadResponse;
				if (requestId !== requestRef.current) {
					return;
				}
				if (!response || response.ok !== true) {
					setRangeError(response?.error ?? 'read-failed');
					return;
				}
				if (response.binary === true || response.canReadText === false) {
					stoppedRef.current = true;
					setBinaryDetected(true);
					setExhausted(true);
					return;
				}
				const chunk = typeof response.content === 'string' ? response.content : '';
				const rawNext =
					typeof response.nextOffset === 'number'
						? response.nextOffset
						: offset + (response.bytesRead ?? 0);
				// info 偏移未前进视为终止，避免异常响应导致无限续读
				const advanced = rawNext > offset;
				nextOffsetRef.current = advanced ? rawNext : offset;
				setNextOffset(nextOffsetRef.current);
				if (chunk) {
					setExtraContent((prev) => prev + chunk);
				}
				const more =
					advanced && response.truncated === true && nextOffsetRef.current < totalBytes;
				stoppedRef.current = !more;
				setExhausted(!more);
			} catch (err) {
				if (requestId !== requestRef.current) {
					return;
				}
				setRangeError(err instanceof Error ? err.message : String(err));
			} finally {
				if (requestId === requestRef.current) {
					loadingRef.current = false;
					setLoadingMore(false);
				}
			}
		})();
	}, [preview, rangeEnabled, shell, totalBytes]);

	/** 合并首窗口与续读内容 */
	const content = useMemo(
		() => `${preview?.content ?? ''}${extraContent}`,
		[preview?.content, extraContent]
	);
	/** 是否仍有更多内容可续读 */
	const hasMore =
		rangeEnabled && !exhausted && !binaryDetected && nextOffset < totalBytes;

	return { content, hasMore, loadingMore, rangeError, binaryDetected, loadMore };
}
