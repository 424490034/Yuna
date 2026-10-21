/**
 * ServiceListPanel — 常驻服务列表视图。
 *
 * 列出当前工作区内的常驻服务（开发服务器 / 监听器 / 预览服务）：
 * 名称、状态、生命周期模式、就绪信息，并提供「读日志 / 停止 / 重启」动作。
 * 数据经 nodeServer 的常驻服务 RPC 通道获取；守护进程不可用时展示明确原因。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import {
	buildServiceBody,
	useListServices,
	useReadServiceLogs,
	useRestartService,
	useStopService,
	type ServiceListItemView,
} from '../../apis/service';
import {
	ServiceActionButton,
	ServiceActions,
	ServiceErrorText,
	ServiceListEmpty,
	ServiceListHeader,
	ServiceListItem,
	ServiceListRoot,
	ServiceMeta,
	ServiceName,
	ServiceStateDot,
} from './serviceList.styles';

/** 列表刷新间隔（毫秒） */
const REFRESH_INTERVAL_MS = 5000;

/** 状态到色调的映射 */
function toneOf(service: ServiceListItemView): 'running' | 'ready' | 'stopped' | 'failed' {
	if (service.state === 'failed') {
		return 'failed';
	}
	if (service.state === 'ready') {
		return 'ready';
	}
	if (service.state === 'running' || service.state === 'starting') {
		return 'running';
	}
	return 'stopped';
}

/** 运行时长文案（秒 → 人类可读） */
function formatUptime(startedAt: number, now: number): string {
	const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
	if (seconds < 60) {
		return `${seconds}s`;
	}
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) {
		return `${minutes}m`;
	}
	return `${Math.floor(minutes / 60)}h`;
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
	const [busyName, setBusyName] = useState<string | null>(null);
	const [logText, setLogText] = useState<string | null>(null);
	const [now, setNow] = useState(() => Date.now());
	const [enabled, setEnabled] = useState<boolean | null>(null);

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

	/** 拉取服务列表 */
	const refresh = useCallback(async () => {
		try {
			const response = await listRequest({
				data: buildServiceBody('services:list', threadId ? [threadId] : []),
			});
			const data = response?.data;
			if (data?.ok) {
				setServices(data.services ?? []);
				setError(null);
			} else {
				setError(data?.error ?? t('services.unavailable'));
			}
		} catch {
			setError(t('services.unavailable'));
		}
	}, [listRequest, t, threadId]);

	useEffect(() => {
		if (enabled !== true) {
			return;
		}
		void refresh();
		const timer = setInterval(() => {
			void refresh();
		}, REFRESH_INTERVAL_MS);
		return () => clearInterval(timer);
	}, [refresh, enabled]);

	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);

	/** 读取服务日志 */
	const handleReadLogs = useCallback(
		async (name: string) => {
			setBusyName(name);
			try {
				const response = await logsRequest({
					data: buildServiceBody('services:logs', [name, 200, ...(threadId ? [threadId] : [])]),
				});
				const data = response?.data;
				setLogText(data?.ok ? data.text ?? '' : (data?.error ?? t('services.unavailable')));
			} catch {
				setLogText(t('services.unavailable'));
			} finally {
				setBusyName(null);
			}
		},
		[logsRequest, t, threadId],
	);

	/** 停止服务 */
	const handleStop = useCallback(
		async (name: string) => {
			setBusyName(name);
			try {
				const response = await stopRequest({
					data: buildServiceBody('services:stop', [name, ...(threadId ? [threadId] : [])]),
				});
				const data = response?.data;
				if (!data?.ok) {
					setError(data?.error ?? t('services.unavailable'));
				} else {
					setError(null);
				}
			} catch {
				setError(t('services.unavailable'));
			} finally {
				setBusyName(null);
				await refresh();
			}
		},
		[stopRequest, refresh, t, threadId],
	);

	/** 重启服务 */
	const handleRestart = useCallback(
		async (name: string) => {
			setBusyName(name);
			try {
				const response = await restartRequest({
					data: buildServiceBody('services:restart', [name, ...(threadId ? [threadId] : [])]),
				});
				const data = response?.data;
				if (!data?.ok) {
					setError(data?.error ?? t('services.unavailable'));
				} else {
					setError(null);
				}
			} catch {
				setError(t('services.unavailable'));
			} finally {
				setBusyName(null);
				await refresh();
			}
		},
		[restartRequest, refresh, t, threadId],
	);

	/** 服务条目列表 */
	const items = useMemo(
		() =>
			services.map((service) => (
				<ServiceListItem key={service.name} data-service-name={service.name}>
					<ServiceStateDot data-tone={toneOf(service)} />
					<ServiceName title={service.name}>{service.name}</ServiceName>
					<ServiceMeta>
						{service.state} · {service.mode} · {formatUptime(service.startedAt, now)}
						{service.pid ? ` · pid ${service.pid}` : ''}
					</ServiceMeta>
					<ServiceActions>
						<ServiceActionButton
							type="button"
							disabled={busyName === service.name}
							onClick={() => void handleReadLogs(service.name)}
						>
							{t('services.action.logs')}
						</ServiceActionButton>
						<ServiceActionButton
							type="button"
							disabled={busyName === service.name}
							onClick={() => void handleRestart(service.name)}
						>
							{t('services.action.restart')}
						</ServiceActionButton>
						<ServiceActionButton
							type="button"
							disabled={busyName === service.name}
							onClick={() => void handleStop(service.name)}
						>
							{t('services.action.stop')}
						</ServiceActionButton>
					</ServiceActions>
				</ServiceListItem>
			)),
		[services, busyName, now, handleReadLogs, handleRestart, handleStop, t],
	);

	if (enabled !== true) {
		return null;
	}

	return (
		<ServiceListRoot data-testid="service-list-panel">
			<ServiceListHeader>
				<span>{t('services.title')}</span>
			</ServiceListHeader>
			{error ? <ServiceErrorText data-testid="service-list-error">{error}</ServiceErrorText> : null}
			{services.length === 0 && !error ? (
				<ServiceListEmpty data-testid="service-list-empty">{t('services.empty')}</ServiceListEmpty>
			) : null}
			{items}
			{logText !== null ? (
				<ServiceListEmpty data-testid="service-list-logs">
					{logText || t('services.noOutput')}
				</ServiceListEmpty>
			) : null}
		</ServiceListRoot>
	);
}

export default ServiceListPanel;
