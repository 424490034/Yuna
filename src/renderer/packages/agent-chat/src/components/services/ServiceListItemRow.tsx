/**
 * ServiceListItemRow — 常驻服务列表的单条条目。
 *
 * 呈现状态点、服务名、状态元信息与三个动作按钮（读日志 / 重启 / 停止）。
 * 动作在途时：该按钮呈现在途标识（data-loading="true"）并置 aria-disabled，
 * 同一条目的其余按钮同时置 aria-disabled（避免同条目并发操作），其它条目不受影响。
 * 按钮不使用 disabled：禁用态会退出 tab 序列，导致键盘用户在请求在途期间丢失焦点；
 * 重复触发由点击处理自行拦截。
 */

import { memo, useCallback } from 'react';
import type { TFunction } from '../../i18n';
import type { ServiceListItemView } from '../../apis/service';

/** 面板动作类型 */
export type ServiceActionKind = 'logs' | 'restart' | 'stop';

/** 在途动作映射（服务名 → 动作类型；键缺省表示该服务当前无在途动作） */
export type ServiceBusyMap = Record<string, ServiceActionKind>;

type Props = {
	/** 翻译函数 */
	t: TFunction;
	/** 服务条目 */
	service: ServiceListItemView;
	/** 当前时刻（用于换算运行时长） */
	now: number;
	/** 本条目在途的动作（无在途动作为 null） */
	busyAction: ServiceActionKind | null;
	/** 读日志 */
	onReadLogs: (name: string) => Promise<void>;
	/** 重启 */
	onRestart: (name: string) => Promise<void>;
	/** 停止 */
	onStop: (name: string) => Promise<void>;
};

/** 状态到色调的映射（语义色由样式表的主题令牌承接） */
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

/** 运行时长文案（分钟级粒度：秒级粒度需要每秒重渲染，收益不足） */
function formatUptime(startedAt: number, now: number): string {
	const minutes = Math.max(0, Math.floor((now - startedAt) / 60000));
	if (minutes < 60) {
		return `${minutes}m`;
	}
	return `${Math.floor(minutes / 60)}h`;
}

/** 常驻服务列表条目 */
export const ServiceListItemRow = memo<Props>(function ServiceListItemRow({
	t,
	service,
	now,
	busyAction,
	onReadLogs,
	onRestart,
	onStop,
}) {
	/** 本条目是否存在在途动作 */
	const busy = busyAction !== null;

	/** 读日志（在途期间忽略重复触发） */
	const handleLogs = useCallback(() => {
		if (busy) {
			return;
		}
		void onReadLogs(service.name);
	}, [busy, onReadLogs, service.name]);

	/** 重启（在途期间忽略重复触发） */
	const handleRestart = useCallback(() => {
		if (busy) {
			return;
		}
		void onRestart(service.name);
	}, [busy, onRestart, service.name]);

	/** 停止（在途期间忽略重复触发） */
	const handleStop = useCallback(() => {
		if (busy) {
			return;
		}
		void onStop(service.name);
	}, [busy, onStop, service.name]);

	return (
		<div className="ref-service-list-item" data-service-name={service.name}>
			<span className="ref-service-list-dot" data-tone={toneOf(service)} />
			<span className="ref-service-list-name" title={service.name}>
				{service.name}
			</span>
			<span className="ref-service-list-meta">
				{service.state} · {service.mode} · {formatUptime(service.startedAt, now)}
				{service.pid ? ` · pid ${service.pid}` : ''}
			</span>
			<div className="ref-service-list-actions">
				<button
					type="button"
					className="ref-service-list-btn"
					data-action="logs"
					aria-disabled={busy}
					aria-busy={busyAction === 'logs'}
					data-loading={busyAction === 'logs' ? 'true' : undefined}
					onClick={handleLogs}
				>
					{t('services.action.logs')}
				</button>
				<button
					type="button"
					className="ref-service-list-btn"
					data-action="restart"
					aria-disabled={busy}
					aria-busy={busyAction === 'restart'}
					data-loading={busyAction === 'restart' ? 'true' : undefined}
					onClick={handleRestart}
				>
					{t('services.action.restart')}
				</button>
				<button
					type="button"
					className="ref-service-list-btn"
					data-action="stop"
					aria-disabled={busy}
					aria-busy={busyAction === 'stop'}
					data-loading={busyAction === 'stop' ? 'true' : undefined}
					onClick={handleStop}
				>
					{t('services.action.stop')}
				</button>
			</div>
		</div>
	);
});
