/**
 * Yuna 主工作区纯 UI 子块
 * 从主工作区壳拆出的独立展示组件，仅依赖传入 props 与流式订阅。
 */
import { memo, useLayoutEffect, type RefObject } from 'react';
import { useStreaming } from '../../../../../agent-chat/src/utils/streamingStore';
import type { AutoUpdateStatus } from '../../../../../agent-chat/src/types/ipcTypes';
import type { TFunction } from '../../../../../agent-chat/src/i18n';

/** 自动更新"已下载就绪"状态（从 AutoUpdateStatus 收窄） */
type UpdateReadyStatus = Extract<AutoUpdateStatus, { state: 'downloaded' }>;

/** MessagesScrollSync 组件 props */
type MessagesScrollSyncProps = {
	hasConversation: boolean;
	pinMessagesToBottomRef: RefObject<boolean>;
	scheduleMessagesScrollToBottom: () => void;
	syncMessagesScrollIndicators: () => void;
};

/**
 * 流式跟随滚动：订阅 streamingStore 的 streaming 字段，仅该子组件按 token 重渲染，
 * 粘底时每次 token 变化都调度一帧合并滚动，App 根不再因 streaming 重渲染。
 */
export const MessagesScrollSync = memo(function MessagesScrollSync({
	hasConversation,
	pinMessagesToBottomRef,
	scheduleMessagesScrollToBottom,
	syncMessagesScrollIndicators,
}: MessagesScrollSyncProps) {
	/** 当前流式输出文本（仅用于触发本组件重渲染） */
	const streaming = useStreaming();
	useLayoutEffect(() => {
		if (!hasConversation) return;
		if (pinMessagesToBottomRef.current) {
			scheduleMessagesScrollToBottom();
		}
		const rafId = requestAnimationFrame(() => {
			syncMessagesScrollIndicators();
		});
		return () => cancelAnimationFrame(rafId);
	}, [hasConversation, streaming, pinMessagesToBottomRef, scheduleMessagesScrollToBottom, syncMessagesScrollIndicators]);
	return null;
});

/** UpdateReadyToast 组件 props */
type UpdateReadyToastProps = {
	/** 已下载就绪的更新状态 */
	updateStatus: UpdateReadyStatus;
	/** 安装更新回调 */
	onInstallUpdate: () => void;
	/** 打开下载目录回调 */
	onOpenUpdateFolder: () => void;
	/** 多语言翻译函数 */
	t: TFunction;
};

/** 更新就绪提示 toast：macOS 未签名引导打开目录，其余直接重启安装 */
export function UpdateReadyToast({ updateStatus, onInstallUpdate, onOpenUpdateFolder, t }: UpdateReadyToastProps) {
	/** 是否为 macOS 未签名包（不能直接重启安装） */
	const macUnsigned = updateStatus.platform === 'darwin' && !updateStatus.isSigned;
	return (
		<div className="ref-update-ready-toast">
			<span className="ref-update-ready-toast-text">
				{macUnsigned ? t('app.updateReadyMacUnsigned') : t('app.updateReady')}
			</span>
			<button
				type="button"
				className="ref-update-ready-toast-btn"
				onClick={macUnsigned ? onOpenUpdateFolder : onInstallUpdate}
			>
				{macUnsigned ? t('app.openDownloadFolder') : t('settings.autoUpdate.restartNow')}
			</button>
		</div>
	);
}
