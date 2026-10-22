/**
 * ServiceListPanel — 常驻服务列表视图。
 *
 * 列出当前会话的常驻服务（名称、状态、生命周期模式、就绪信息），并提供「读日志 / 停止 / 重启」动作；
 * 数据经 nodeServer 的常驻服务 RPC 通道获取；呈现走工作区主题体系（ref-service-list* class + --void-* 令牌）。
 * 面板是会话私有视图：会话切换时复位上一会话的条目 / 日志 / 错误与在途状态。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import {
	buildServiceBody,
	useListServices,
	useReadServiceLogs,
	useRestartService,
	useStopService,
	type ServiceListItemView,
	type ServiceListResponse,
} from '../../apis/service';
import { ServiceListItemRow, type ServiceActionKind, type ServiceBusyMap } from './ServiceListItemRow';

/** 列表刷新间隔（毫秒） */
const REFRESH_INTERVAL_MS = 5000;

/** 动作执行入参 */
interface ActionInput {
	/** 目标服务名 */
	name: string;
	/** 动作类型 */
	action: ServiceActionKind;
	/** 发起请求 */
	send: () => Promise<{ data: ServiceListResponse } | undefined>;
	/** 结果落地 */
	apply: (data: ServiceListResponse | undefined) => void;
}

/** 常驻服务列表视图 */
export function ServiceListPanel({ threadId }: { threadId?: string }) {
	const { t } = useI18n();
	const [, listRequest] = useListServices();
	const [, logsRequest] = useReadServiceLogs();
	const [, stopRequest] = useStopService();
	const [, restartRequest] = useRestartService();
	const [services, setServices] = useState<ServiceListItemView[]>([]);
	const [error, setError] = useState<string | null>(null);
	/** 在途动作（按服务名索引：不同服务的并发动作互不覆盖） */
	const [busy, setBusy] = useState<ServiceBusyMap>({});
	const [logText, setLogText] = useState<string | null>(null);
	/** 动作状态播报文本（供读屏用户感知请求在途与结束） */
	const [statusText, setStatusText] = useState('');
	const [enabled, setEnabled] = useState<boolean | null>(null);
	/** 在途服务名集合（同步镜像：拦截同一服务的重复触发） */
	const pendingRef = useRef(new Set<string>());
	/** 当前会话标识（用于丢弃会话切换前返回的在途响应） */
	const threadRef = useRef(threadId);
	threadRef.current = threadId;

	/** 查询能力开关（关闭时不展示本视图） */
	const loadCapability = useCallback(async () => {
		try {
			const response = await listRequest({ data: buildServiceBody('services:capability') });
			const data = response?.data;
			setEnabled(data?.ok ? data.enabled === true : false);
		} catch {
			setEnabled(false);
		}
	}, [listRequest]);

	useEffect(() => {
		void loadCapability();
	}, [loadCapability]);

	/** 会话切换时复位面板状态（条目 / 日志 / 错误 / 在途动作 / 播报文本） */
	useEffect(() => {
		setServices([]);
		setLogText(null);
		setError(null);
		setBusy({});
		setStatusText('');
		pendingRef.current.clear();
	}, [threadId]);

	/** 拉取服务列表（列举失败时清空条目，避免残留上一轮结果） */
	const refresh = useCallback(async () => {
		const requestThread = threadId;
		try {
			const response = await listRequest({ data: buildServiceBody('services:list', threadId ? [threadId] : []) });
			const data = response?.data;
			if (threadRef.current !== requestThread) {
				return;
			}
			setServices(data?.ok ? data.services ?? [] : []);
			setError(data?.ok ? null : (data?.error ?? t('services.unavailable')));
		} catch {
			if (threadRef.current !== requestThread) {
				return;
			}
			setServices([]);
			setError(t('services.unavailable'));
		}
	}, [listRequest, t, threadId]);

	/** 面板可见时轮询服务列表 */
	useEffect(() => {
		if (enabled !== true) {
			return;
		}
		void refresh();
		const timer = setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
		return () => clearInterval(timer);
	}, [refresh, enabled]);

	/** 播报动作状态（供读屏用户感知请求在途与结束） */
	const announce = useCallback(
		(action: ServiceActionKind, name: string, phase: 'running' | 'done') => {
			setStatusText(t(`services.action.${action}.${phase}`, { name }));
		},
		[t],
	);

	/** 执行一次服务动作（统一处理在途标记、状态播报与结果落地） */
	const runAction = useCallback(
		async (input: ActionInput): Promise<void> => {
			const { name, action, send, apply } = input;
			if (pendingRef.current.has(name)) {
				return;
			}
			pendingRef.current.add(name);
			setBusy((prev) => ({ ...prev, [name]: action }));
			announce(action, name, 'running');
			try {
				apply((await send())?.data);
			} catch {
				apply(undefined);
			} finally {
				pendingRef.current.delete(name);
				setBusy((prev) => {
					const next = { ...prev };
					delete next[name];
					return next;
				});
				announce(action, name, 'done');
			}
		},
		[announce],
	);

	/** 各动作的请求发起器（参数位次与 nodeServer 侧约定一致） */
	const requestByAction = useMemo(
		() => ({
			logs: (name: string) => logsRequest({ data: buildServiceBody('services:logs', [name, 200, ...(threadId ? [threadId] : [])]) }),
			stop: (name: string) => stopRequest({ data: buildServiceBody('services:stop', [name, ...(threadId ? [threadId] : [])]) }),
			restart: (name: string) => restartRequest({ data: buildServiceBody('services:restart', [name, ...(threadId ? [threadId] : [])]) }),
		}),
		[logsRequest, restartRequest, stopRequest, threadId],
	);

	/** 执行服务动作（读日志 / 停止 / 重启） */
	const handleAction = useCallback(
		async (action: ServiceActionKind, name: string): Promise<void> => {
			if (action === 'logs') {
				setLogText(null);
			}
			await runAction({
				name,
				action,
				send: () => requestByAction[action](name),
				apply: (data) => {
					if (action === 'logs') {
						setLogText(data?.ok ? data.text ?? '' : (data?.error ?? t('services.unavailable')));
						return;
					}
					setError(data?.ok ? null : (data?.error ?? t('services.unavailable')));
				},
			});
			if (action !== 'logs') {
				await refresh();
			}
		},
		[refresh, requestByAction, runAction, t],
	);

	/** 读日志 */
	const handleReadLogs = useCallback((name: string) => handleAction('logs', name), [handleAction]);
	/** 重启 */
	const handleRestart = useCallback((name: string) => handleAction('restart', name), [handleAction]);
	/** 停止 */
	const handleStop = useCallback((name: string) => handleAction('stop', name), [handleAction]);

	/** 服务条目列表（运行时长按分钟级呈现，随列表刷新更新） */
	const items = useMemo(() => {
		const now = Date.now();
		return services.map((service) => (
			<ServiceListItemRow
				key={service.name}
				t={t}
				service={service}
				now={now}
				busyAction={busy[service.name] ?? null}
				onReadLogs={handleReadLogs}
				onRestart={handleRestart}
				onStop={handleStop}
			/>
		));
	}, [services, busy, t, handleReadLogs, handleRestart, handleStop]);

	if (enabled !== true) {
		return null;
	}

	return (
		<div className="ref-service-list" data-testid="service-list-panel">
			<div className="ref-service-list-head">
				<span>{t('services.title')}</span>
			</div>
			{error ? <div className="ref-service-list-error" data-testid="service-list-error">{error}</div> : null}
			{services.length === 0 && !error ? (
				<div className="ref-service-list-empty" data-testid="service-list-empty">
					{t('services.empty')}
				</div>
			) : null}
			{items}
			{logText !== null ? (
				<div className="ref-service-list-empty" data-kind="logs" data-testid="service-list-logs">{logText || t('services.noOutput')}</div>
			) : null}
			<div className="ref-service-list-status" role="status" aria-live="polite" data-testid="service-list-status">
				{statusText}
			</div>
		</div>
	);
}

type ServiceListMountProps = {
	/** 是否存在对话（无对话的新会话不展示常驻服务面板） */
	hasConversation: boolean;
	/** 会话线程标识（透传给列举请求） */
	threadId?: string;
};

/** 常驻服务面板的挂载位：仅在存在对话的会话渲染 */
export function ServiceListMount({ hasConversation, threadId }: ServiceListMountProps) {
	if (!hasConversation) {
		return null;
	}
	return <ServiceListPanel threadId={threadId} />;
}

export default ServiceListPanel;
