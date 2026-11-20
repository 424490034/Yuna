/**
 * SettingsPhase7DownloadsCard — 七期下载队列卡片。
 *
 * 通过七期运行时 RPC 发起 HTTP(S) 下载、查看活动/历史任务并取消。
 */

import { useCallback, useMemo, useState } from 'react';
import type { Phase7CapabilitySettings } from '../../../../../../../../../shared/ide/capabilityPhase7Settings';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';

/** 下载任务快照 */
interface DownloadsTask {
	id: string;
	url: string;
	destPath: string;
	status: string;
	receivedBytes: number;
	totalBytes: number | null;
	error?: string | null;
	resumed?: boolean;
	failure?: { code?: string; message?: string } | null;
}

/** 下载状态响应 */
interface DownloadsStatusResponse {
	rootDir?: string;
	active?: DownloadsTask[];
	history?: DownloadsTask[];
}

/** 卡片入参 */
interface SettingsPhase7DownloadsCardProps {
	/** 七期能力设置 */
	settings: Phase7CapabilitySettings;
}

/** 字段入参 */
interface DownloadsFieldProps {
	id: string;
	label: string;
	value: string | number;
	type?: 'text' | 'number';
	onChange: (value: string) => void;
}

/** 任务行入参 */
interface DownloadsTaskItemProps {
	task: DownloadsTask;
	loading: boolean;
	onCancel?: (id: string) => void;
}

/** 读取任务错误说明 */
function readTaskError(task: DownloadsTask): string {
	if (task.error) {
		return task.error;
	}
	return task.failure?.message ?? '';
}

/** 格式化任务字节进度 */
function formatTaskBytes(task: DownloadsTask): string {
	/** 总字节数文案 */
	const total = task.totalBytes === null ? '未知' : String(task.totalBytes);
	return `已接收 ${task.receivedBytes} / ${total} 字节`;
}

/** 渲染通用输入字段 */
function DownloadsField({ id, label, value, type = 'text', onChange }: DownloadsFieldProps) {
	return (
		<div className="ref-settings-field">
			<label className="ref-settings-git-label" htmlFor={id}>
				{label}
			</label>
			<input
				id={id}
				className="ref-settings-a-input-full"
				aria-label={label}
				type={type}
				value={value}
				onChange={(event) => onChange(event.target.value)}
			/>
		</div>
	);
}

/** 渲染单个下载任务 */
function DownloadsTaskItem({ task, loading, onCancel }: DownloadsTaskItemProps) {
	/** 任务错误说明 */
	const taskError = readTaskError(task);
	return (
		<div className="ref-settings-field">
			<div className="ref-settings-field-row">
				<span className="ref-settings-git-label">{task.id}</span>
				<span className="ref-settings-field-hint">{task.status}</span>
			</div>
			<p className="ref-settings-field-hint">{task.url}</p>
			<p className="ref-settings-field-hint">{task.destPath}</p>
			<p className="ref-settings-field-hint">{formatTaskBytes(task)}</p>
			{task.resumed ? <p className="ref-settings-field-hint">断点续传</p> : null}
			{taskError ? <p className="ref-settings-field-hint">{taskError}</p> : null}
			{onCancel ? (
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={loading}
					onClick={() => onCancel(task.id)}
				>
					取消
				</button>
			) : null}
		</div>
	);
}

/** 七期下载队列卡片 */
export function SettingsPhase7DownloadsCard({ settings }: SettingsPhase7DownloadsCardProps) {
	/** 下载地址输入 */
	const [url, setUrl] = useState('');
	/** 目标文件输入 */
	const [destPath, setDestPath] = useState('');
	/** 根目录输入 */
	const [rootDir, setRootDir] = useState('');
	/** 单任务字节上限 */
	const [maxBytes, setMaxBytes] = useState(settings.downloads.maxBytes);
	/** 下载超时毫秒 */
	const [timeoutMs, setTimeoutMs] = useState(settings.downloads.timeoutMs);
	/** 是否刚刚成功发起下载 */
	const [startSucceeded, setStartSucceeded] = useState(false);
	/** 当前下载服务实际使用的根目录 */
	const [activeRootDir, setActiveRootDir] = useState('');
	/** 下载队列运行时状态 */
	const { data, error, loading, run } = usePhase7Runtime<DownloadsStatusResponse>({
		domain: 'downloads',
		action: 'status',
		auto: true,
	});
	/** 去除首尾空白后的下载地址 */
	const trimmedUrl = useMemo(() => url.trim(), [url]);
	/** 去除首尾空白后的目标文件 */
	const trimmedDestPath = useMemo(() => destPath.trim(), [destPath]);
	/** 去除首尾空白后的根目录 */
	const trimmedRootDir = useMemo(() => rootDir.trim(), [rootDir]);
	/** 活跃任务列表 */
	const activeTasks = useMemo(() => data?.active ?? [], [data]);
	/** 历史任务列表 */
	const historyTasks = useMemo(() => data?.history ?? [], [data]);
	/** 是否存在任务 */
	const hasTasks = activeTasks.length > 0 || historyTasks.length > 0;
	/** 开始按钮是否禁用 */
	const startDisabled = loading || trimmedUrl.length === 0 || trimmedDestPath.length === 0;

	/** 发起下载 */
	const handleStart = useCallback(async () => {
		if (startDisabled) {
			return;
		}
		setStartSucceeded(false);
		/** 下载启动结果 */
		const result = await run('start', {
			url: trimmedUrl,
			destPath: trimmedDestPath,
			...(trimmedRootDir ? { rootDir: trimmedRootDir } : {}),
			maxBytes,
			timeoutMs,
		});
		if (!result.ok) {
			return;
		}
		/** 此次下载实际使用的根目录 */
		const startedRootDir = result.data?.rootDir ?? trimmedRootDir;
		setActiveRootDir(startedRootDir);
		await run('status', startedRootDir ? { rootDir: startedRootDir } : {});
		setStartSucceeded(true);
	}, [startDisabled, run, trimmedUrl, trimmedDestPath, trimmedRootDir, maxBytes, timeoutMs]);
	/** 刷新下载队列 */
	const handleRefresh = useCallback(() => {
		if (!loading) {
			void run('status', activeRootDir ? { rootDir: activeRootDir } : {});
		}
	}, [activeRootDir, loading, run]);

	/** 取消指定任务 */
	const handleCancel = useCallback(async (id: string) => {
		/** 取消请求参数 */
		const payload = { id, ...(activeRootDir ? { rootDir: activeRootDir } : {}) };
		/** 取消结果 */
		const result = await run('cancel', payload);
		if (result.ok) {
			await run('status', activeRootDir ? { rootDir: activeRootDir } : {});
		}
	}, [activeRootDir, run]);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-phase7-downloads-card">
			<div className="ref-settings-agent-card-title">下载队列</div>
			<p className="ref-settings-agent-card-desc">
				通过七期运行时下载服务发起 HTTP(S) 下载、查看活动/历史任务并取消。
			</p>
			<DownloadsField id="phase7-downloads-url" label="下载地址" value={url} onChange={setUrl} />
			<DownloadsField id="phase7-downloads-dest" label="目标文件" value={destPath} onChange={setDestPath} />
			<DownloadsField id="phase7-downloads-root" label="根目录（可选）" value={rootDir} onChange={setRootDir} />
			<DownloadsField
				id="phase7-downloads-max-bytes"
				label="最大字节数"
				value={maxBytes}
				type="number"
				onChange={(value) => setMaxBytes(Number(value))}
			/>
			<DownloadsField
				id="phase7-downloads-timeout"
				label="超时毫秒"
				value={timeoutMs}
				type="number"
				onChange={(value) => setTimeoutMs(Number(value))}
			/>
			<div className="ref-settings-field-row">
				<button type="button" className="ref-settings-agent-new-btn" disabled={startDisabled} onClick={() => void handleStart()}>
					开始下载
				</button>
				<button type="button" className="ref-settings-agent-new-btn" disabled={loading} onClick={handleRefresh}>
					刷新队列
				</button>
			</div>
			{loading ? (
				<p className="ref-settings-field-hint" role="status">
					读取中...
				</p>
			) : null}
			{startSucceeded ? (
				<div className="ref-settings-plugins-inline-notice" role="status">
					已开始下载
				</div>
			) : null}
			{error ? (
				<div className="ref-settings-plugins-inline-error" role="alert">
					{`操作失败：${error.error}`}
				</div>
			) : null}
			{data?.rootDir ? (
				<p className="ref-settings-field-hint">{`下载根目录：${data.rootDir}`}</p>
			) : null}
			{data && !loading && !hasTasks ? (
				<p className="ref-settings-field-hint" role="status">
					暂无下载任务
				</p>
			) : null}
			{activeTasks.map((task) => (
				<DownloadsTaskItem key={`active-${task.id}`} task={task} loading={loading} onCancel={handleCancel} />
			))}
			{historyTasks.map((task) => (
				<DownloadsTaskItem key={`history-${task.id}`} task={task} loading={loading} />
			))}
		</div>
	);
}
