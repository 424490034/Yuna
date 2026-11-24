import { useI18n } from '../../i18n';

type Props = {
	/** 是否还有更多内容可续读 */
	hasMore: boolean;
	/** 续读请求进行中 */
	loading: boolean;
	/** 续读失败信息 */
	error: string | null;
	/** 续读命中二进制 */
	binaryDetected: boolean;
	/** 触发续读（重试复用同一入口） */
	onLoadMore: () => void;
};

/**
 * 大文本续读状态条：展示截断/加载中/错误/二进制状态，并提供按需续读入口。
 * 仅在存在续读状态时渲染，不改变普通预览布局。
 */
export function AgentFilePreviewRangeFooter({
	hasMore,
	loading,
	error,
	binaryDetected,
	onLoadMore,
}: Props) {
	const { t } = useI18n();
	if (!hasMore && !loading && !error && !binaryDetected) {
		return null;
	}
	const showAction = hasMore && !binaryDetected;
	return (
		<div className="ref-agent-file-preview-range-footer">
			<span className="ref-agent-file-preview-range-status">
				{binaryDetected
					? t('app.filePreviewRangeBinary')
					: error
						? t('app.filePreviewRangeError', { detail: error })
						: loading
							? t('app.filePreviewLoadingMore')
							: t('app.filePreviewRangeMore')}
			</span>
			{showAction ? (
				<button
					type="button"
					className="ref-agent-file-preview-open-btn"
					disabled={loading}
					onClick={onLoadMore}
				>
					{error ? t('app.filePreviewRangeRetry') : t('app.filePreviewLoadMore')}
				</button>
			) : null}
		</div>
	);
}
