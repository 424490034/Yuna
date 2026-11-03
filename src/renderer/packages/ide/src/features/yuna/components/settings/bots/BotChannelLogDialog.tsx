// info 渠道日志弹窗（ThemeModal 范式）：复用后端 ChannelsLogs 路由按渠道拉取运行日志
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ThemeModal } from '../codeCli/dialogs/configEdit.styles';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import type { TFunction } from '../../../i18n';
import type { BotChannelLogEntry } from './botChannelLogTypes';

/** 渠道日志查询响应负载（后端 ChannelsLogs 路由出参） */
interface ChannelLogsPayload {
	success?: boolean;
	logs?: BotChannelLogEntry[];
	error?: string;
}

/** 渠道日志查询参数（后端 ChannelsLogs 路由入参） */
interface ChannelLogsQuery {
	/** 渠道类型（bot 平台名） */
	channelType: string;
	/** 账号 id（bot 集成 id） */
	accountId: string;
}

/** 日志级别样式后缀 */
type LogLevelSuffix = 'error' | 'warn' | 'info' | 'debug';

/** 日志级别到样式后缀映射（warning 归并为 warn，未识别级别回落 info） */
const LEVEL_CLASS: Record<string, LogLevelSuffix> = {
	error: 'error',
	warn: 'warn',
	warning: 'warn',
	info: 'info',
	debug: 'debug',
};

/** 弹窗入参 */
type BotChannelLogDialogProps = {
	/** 是否打开 */
	open: boolean;
	/** 渠道类型（bot 平台名） */
	channelType: string;
	/** 账号 id（bot 集成 id） */
	accountId: string;
	/** 翻译函数 */
	t: TFunction;
	/** 关闭回调 */
	onClose: () => void;
};

/**
 * 归一化日志级别为样式后缀
 * @param level 后端返回的日志级别
 * @returns 样式修饰类后缀
 */
function levelSuffix(level: string): LogLevelSuffix {
	return LEVEL_CLASS[level] ?? 'info';
}

/**
 * 渠道日志弹窗：打开时拉取一次，支持手动刷新，日志追加后自动滚动到底部
 */
export function BotChannelLogDialog({ open, channelType, accountId, t, onClose }: BotChannelLogDialogProps) {
	// info 日志条目（响应后写入）
	const [logs, setLogs] = useState<BotChannelLogEntry[]>([]);
	// info 拉取失败提示（非空时展示错误行）
	const [error, setError] = useState('');
	// info 日志滚动容器引用（数据更新后滚到底部）
	const containerRef = useRef<HTMLDivElement | null>(null);
	// info 刷新序号：递增触发 effect 重拉（手动刷新按钮共用）
	const [tick, setTick] = useState(0);

	// info 手动触发的日志查询请求（axios-hooks 全局 baseURL 已指向主进程 nodeServer）
	const [{ loading }, fetchLogs] = useRequest<ChannelLogsPayload, ChannelLogsQuery>(
		{ url: NodeIPCServerUrl.ChannelsLogs, method: 'post' },
		{ manual: true },
	);

	// info 请求参数（渠道唯一键为 platform:id，与 botChannelStatus 桥接取键一致）
	const requestBody = useMemo<ChannelLogsQuery>(
		() => ({ channelType, accountId }),
		[channelType, accountId],
	);

	// info 打开 / 刷新 / 请求体变化时拉取日志（cancelled 防止竞态回写）
	useEffect(() => {
		if (!open) {
			return;
		}
		let cancelled = false;
		void (async () => {
			try {
				const res = await fetchLogs({ data: requestBody });
				if (cancelled) {
					return;
				}
				const payload = res.data as ChannelLogsPayload | undefined;
				if (payload?.success) {
					setLogs(payload.logs ?? []);
					setError('');
				} else {
					setLogs([]);
					setError(payload?.error || t('bots.log.loadFailed'));
				}
			} catch (e) {
				if (!cancelled) {
					setLogs([]);
					setError(e instanceof Error ? e.message : t('bots.log.loadFailed'));
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [open, tick, requestBody, fetchLogs, t]);

	// info 日志变化后滚动到底部（与旧版 ChannelLogModal 行为一致）
	useEffect(() => {
		const el = containerRef.current;
		if (el) {
			el.scrollTop = el.scrollHeight;
		}
	}, [logs]);

	// info 弹窗关闭时清空状态，避免下次打开闪现旧数据
	useEffect(() => {
		if (!open) {
			setLogs([]);
			setError('');
			setTick(0);
		}
	}, [open]);

	// info 手动刷新：递增 tick 触发上方 effect 重拉（期间按钮 disabled 感知 loading）
	const handleRefresh = useCallback(() => {
		setTick((n) => n + 1);
	}, []);

	// info 格式化时间戳为本地时间文本
	const formatTime = useCallback((ts: number): string => new Date(ts).toLocaleTimeString(), []);

	return (
		<ThemeModal
			open={open}
			title={t('bots.log.title')}
			onCancel={onClose}
			footer={null}
			width={700}
			getContainer={getYunaRootPopupContainer}
		>
			<div className="ref-bots-log-dialog">
				<div className="ref-bots-log-toolbar">
					<button
						type="button"
						className="ref-settings-bot-chip-btn"
						onClick={handleRefresh}
						disabled={loading}
					>
						{loading ? t('bots.log.refreshing') : t('bots.log.refresh')}
					</button>
				</div>
				<div ref={containerRef} className="ref-bots-log-list">
					{loading ? (
						<div className="ref-bots-log-empty">{t('bots.log.loading')}</div>
					) : error ? (
						<div className="ref-bots-log-empty ref-bots-log-empty--error">{error}</div>
					) : logs.length === 0 ? (
						<div className="ref-bots-log-empty">{t('bots.log.empty')}</div>
					) : (
						logs.map((log, index) => (
							<div
								// info 后端日志为时序追加流，时间戳+索引组合为 key 稳定且不重复
								key={`${log.timestamp}-${index}`}
								className={`ref-bots-log-row is-${levelSuffix(log.level)}`}
							>
								<span className="ref-bots-log-time">[{formatTime(log.timestamp)}]</span>
								<span className="ref-bots-log-level">[{log.level.toUpperCase()}]</span>
								<span className="ref-bots-log-message">{log.message}</span>
							</div>
						))
					)}
				</div>
			</div>
		</ThemeModal>
	);
}
