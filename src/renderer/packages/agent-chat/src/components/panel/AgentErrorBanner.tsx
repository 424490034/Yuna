/**
 * AgentErrorBanner — 失败轮可操作错误横幅。
 *
 * 红色规则线 + 类别标题 + 最多 4 行正文 + 省略行数提示，
 * 并提供重试 / 重试本轮 / 关闭入口；正文阈值与 transcript 错误气泡（8 行）分离。
 * 仅做摘要展示，完整错误仍由 transcript 错误气泡承载。
 */

import { useMemo, useSyncExternalStore, type ReactNode } from 'react';

import { defaultT, useI18nOptional } from '../../i18n';
import { describeChatError } from '../../i18n/translateChatError';
import type { ChatMessageErrorInfo } from '../../types/threadTypes';
import { pluginSlotRegistry, type PluginSlotContext } from '../../extensions/pluginSlotsCore';
import { normalizePluginNode } from '../../extensions/pluginSlotRenderUtils';
import { IconCloseSmall, IconPlay, IconRefresh, IconWarning } from '../common/icons';
import { splitErrorBannerLines } from './errorBubbleLines';

/** 错误横幅入参 */
export interface AgentErrorBannerProps {
	/** 错误原文（摘要来源） */
	content: string;
	/** 失败轮结构化错误信息（缺省时使用通用标题） */
	error?: ChatMessageErrorInfo;
	/** 是否已关闭（由调用方按消息键维护，关闭只影响本横幅） */
	dismissed?: boolean;
	/** 重试提交中：禁用入口并展示忙碌反馈 */
	retrying?: boolean;
	/** 重试入口（复用失败轮重试回调） */
	onRetry?: () => void;
	/** 重试本轮入口（复用轮次重发回调） */
	onRetryTurn?: () => void;
	/** 关闭入口 */
	onDismiss?: () => void;
}

/** 渲染失败轮可操作错误横幅 */
export function AgentErrorBanner({
	content,
	error,
	dismissed = false,
	retrying = false,
	onRetry,
	onRetryTurn,
	onDismiss,
}: AgentErrorBannerProps) {
	// info 无 Provider 的测试环境回退默认语言
	const i18n = useI18nOptional();
	const t = i18n?.t ?? defaultT;
	// info 摘要正文：优先原始错误，缺失时回退结构化详情
	const sourceText = content.trim() ? content : (error?.detail ?? '');
	// info 横幅正文最多展示 4 行
	const view = useMemo(() => splitErrorBannerLines(sourceText), [sourceText]);
	// info 类别标题 / 重置提示仅在结构化错误变化时重算
	const presentation = useMemo(
		() => (error ? describeChatError({ error, detail: sourceText }, t) : null),
		[error, sourceText, t],
	);
	// info 插件额度通知链（官方 shell.quota-notice → shell.quotaNotice）：按错误码认领的
	//      插件补充面（官方语义「条目可替换其认领错误码的通用 Toast」，此处以补充面呈现）
	const slotVersion = useSyncExternalStore(
		pluginSlotRegistry.subscribe,
		pluginSlotRegistry.getVersion,
		pluginSlotRegistry.getVersion,
	);
	const quotaNoticeNode = useMemo((): ReactNode => {
		void slotVersion;
		const registrations = pluginSlotRegistry.list('shell.quotaNotice');
		if (registrations.length === 0) {
			return null;
		}
		// info owner = {code, title, detail}（官方认领依据是错误码；title/detail 供插件补充语境）
		const owner = { code: error?.code ?? null, title: presentation?.title ?? '', detail: sourceText };
		const nodes: ReactNode[] = [];
		for (const registration of registrations) {
			if (typeof registration.elect !== 'function' || typeof registration.renderer !== 'function') {
				continue;
			}
			try {
				const elected = registration.elect(owner);
				if (elected === undefined || elected === null) {
					continue;
				}
				const rendered = registration.renderer({
					threadId: null,
					workspaceRoot: null,
					activeWorkflowId: null,
					t,
					...owner,
				} as PluginSlotContext);
				const node = normalizePluginNode(rendered);
				if (node !== null) {
					nodes.push(
						<div key={`${registration.pluginId}#${nodes.length}`} className="ref-error-banner__quota-notice">
							{node}
						</div>,
					);
				}
			} catch {
				// info 插件选举/渲染缺陷不拖垮错误横幅
			}
		}
		return nodes.length > 0 ? <>{nodes}</> : null;
	}, [slotVersion, error?.code, presentation?.title, sourceText, t]);
	// info 已关闭或无任何错误内容时不渲染
	if (dismissed || (sourceText.trim() === '' && !error)) {
		return null;
	}
	// info 标题优先结构化类别标题，缺省使用通用失败标题
	const title = presentation?.title || t('errors.chatBanner.title');
	// info 重试忙碌文案复用同一入口
	const retryLabel = retrying ? t('errors.chatBanner.retrying') : t('errors.chatBanner.retry');

	return (
		<div
			className={`ref-error-banner ref-error-banner--${presentation?.tone ?? 'danger'}`}
			role="alert"
		>
			<div className="ref-error-banner__main">
				<span className="ref-error-banner__icon" aria-hidden>
					<IconWarning />
				</span>
				<div className="ref-error-banner__text">
					<div className="ref-error-banner__title">{title}</div>
					{view.visibleText ? <div className="ref-error-banner__body">{view.visibleText}</div> : null}
					{view.collapsed ? (
						<span className="ref-error-banner__more">
							{t('errors.chatBanner.moreLines', { count: view.hiddenLines })}
						</span>
					) : null}
					{presentation?.resetHint ? (
						<div className="ref-error-banner__reset">{presentation.resetHint}</div>
					) : null}
					{quotaNoticeNode}
				</div>
			</div>
			{onRetry || onRetryTurn || onDismiss ? (
				<div className="ref-error-banner__actions">
					{onRetry ? (
						<button
							type="button"
							className={`ref-error-banner__btn${retrying ? ' is-busy' : ''}`}
							title={retryLabel}
							aria-label={retryLabel}
							aria-busy={retrying}
							disabled={retrying}
							onClick={onRetry}
						>
							<IconRefresh />
						</button>
					) : null}
					{onRetryTurn ? (
						<button
							type="button"
							className="ref-error-banner__btn"
							title={t('errors.chatBanner.retryTurn')}
							aria-label={t('errors.chatBanner.retryTurn')}
							disabled={retrying}
							onClick={onRetryTurn}
						>
							<IconPlay />
						</button>
					) : null}
					{onDismiss ? (
						<button
							type="button"
							className="ref-error-banner__btn ref-error-banner__btn--dismiss"
							title={t('errors.chatBanner.dismiss')}
							aria-label={t('errors.chatBanner.dismiss')}
							onClick={onDismiss}
						>
							<IconCloseSmall />
						</button>
					) : null}
				</div>
			) : null}
		</div>
	);
}
