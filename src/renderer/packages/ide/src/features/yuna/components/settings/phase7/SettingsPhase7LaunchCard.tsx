/**
 * SettingsPhase7LaunchCard — 七期进程启动卡片。
 *
 * 通过七期运行时 RPC 启动本地可执行文件，查看标准输出/错误并停止进程。
 */

import { useCallback, useMemo, useState } from 'react';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';

/** 启动进程快照 */
interface LaunchProcessSnapshot {
	/** 启动标识 */
	id: string;
	/** 提供方标识 */
	providerId: string;
	/** 子进程 pid */
	pid?: number;
	/** 进程状态 */
	status: string;
	/** 是否仍在运行 */
	running: boolean;
	/** 可执行命令 */
	command: string;
	/** 参数列表 */
	args: string[];
	/** 标准输出 */
	stdout: string;
	/** 标准错误 */
	stderr: string;
	/** 运行时长毫秒 */
	durationMs: number;
}

/** 启动列表响应 */
interface LaunchListResponse {
	/** 活跃进程数量 */
	activeCount?: number;
	/** 进程列表 */
	processes?: LaunchProcessSnapshot[];
}

/** 默认启动超时毫秒 */
const DEFAULT_TIMEOUT_MS = 15000;

/** 按行解析非空文本 */
function parseLines(text: string): string[] {
	return text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
}

/** 七期进程启动卡片 */
export function SettingsPhase7LaunchCard() {
	/** 提供方标识输入 */
	const [providerId, setProviderId] = useState('');
	/** 可执行文件输入 */
	const [executable, setExecutable] = useState('');
	/** 工作目录输入 */
	const [cwd, setCwd] = useState('');
	/** 允许根目录输入（每行一个） */
	const [allowedRootsText, setAllowedRootsText] = useState('');
	/** 参数输入（每行一个） */
	const [argsText, setArgsText] = useState('');
	/** 超时毫秒输入 */
	const [timeoutText, setTimeoutText] = useState(String(DEFAULT_TIMEOUT_MS));
	/** 是否刚刚启动成功 */
	const [started, setStarted] = useState(false);
	/** 七期启动运行时状态 */
	const { data, error, loading, run } = usePhase7Runtime<LaunchListResponse>({
		domain: 'launch',
		action: 'list',
		auto: true,
	});

	/** 去除首尾空白后的提供方标识 */
	const trimmedProviderId = useMemo(() => providerId.trim(), [providerId]);
	/** 去除首尾空白后的可执行文件 */
	const trimmedExecutable = useMemo(() => executable.trim(), [executable]);
	/** 去除首尾空白后的工作目录 */
	const trimmedCwd = useMemo(() => cwd.trim(), [cwd]);
	/** 解析后的允许根目录 */
	const allowedRoots = useMemo(() => parseLines(allowedRootsText), [allowedRootsText]);
	/** 解析后的参数列表 */
	const args = useMemo(() => parseLines(argsText), [argsText]);
	/** 归一化后的超时毫秒 */
	const timeoutMs = useMemo(() => {
		/** 数值化后的超时 */
		const parsed = Number(timeoutText.trim());
		return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_TIMEOUT_MS;
	}, [timeoutText]);
	/** 进程列表 */
	const processes = useMemo(() => data?.processes ?? [], [data]);
	/** 活跃进程数量 */
	const activeCount = data?.activeCount ?? 0;
	/** 启动按钮是否禁用 */
	const startDisabled =
		loading ||
		trimmedProviderId.length === 0 ||
		trimmedExecutable.length === 0 ||
		trimmedCwd.length === 0 ||
		allowedRoots.length === 0;

	/** 启动进程 */
	const handleStart = useCallback(async () => {
		if (startDisabled) {
			return;
		}
		setStarted(false);
		/** 启动结果 */
		const result = await run('start', {
			providerId: trimmedProviderId,
			executable: trimmedExecutable,
			cwd: trimmedCwd,
			allowedRoots,
			args,
			timeoutMs,
			owner: 'phase7-ui',
		});
		if (!result.ok) {
			return;
		}
		await run('list');
		setStarted(true);
	}, [startDisabled, run, trimmedProviderId, trimmedExecutable, trimmedCwd, allowedRoots, args, timeoutMs]);

	/** 刷新进程列表 */
	const handleRefresh = useCallback(() => {
		if (!loading) {
			void run('list');
		}
	}, [loading, run]);

	/** 停止指定进程 */
	const handleStop = useCallback(
		async (id: string) => {
			if (loading) {
				return;
			}
			/** 停止结果 */
			const result = await run('stop', { launchId: id });
			if (result.ok) {
				await run('list');
			}
		},
		[loading, run],
	);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-phase7-launch-card">
			<div className="ref-settings-agent-card-title">进程启动</div>
			<p className="ref-settings-agent-card-desc">
				通过扩展启动服务运行本地可执行文件，查看 stdout/stderr 并停止进程。
			</p>
			<label className="ref-settings-field">
				<span className="ref-settings-git-label">提供方 ID</span>
				<input className="ref-settings-a-input-full" aria-label="提供方 ID" type="text" value={providerId} onChange={(event) => setProviderId(event.target.value)} />
			</label>
			<label className="ref-settings-field">
				<span className="ref-settings-git-label">可执行文件</span>
				<input className="ref-settings-a-input-full" aria-label="可执行文件" type="text" value={executable} onChange={(event) => setExecutable(event.target.value)} />
			</label>
			<label className="ref-settings-field">
				<span className="ref-settings-git-label">工作目录</span>
				<input className="ref-settings-a-input-full" aria-label="工作目录" type="text" value={cwd} onChange={(event) => setCwd(event.target.value)} />
			</label>
			<label className="ref-settings-field">
				<span className="ref-settings-git-label">允许根目录（每行一个）</span>
				<textarea className="ref-settings-search-textarea" aria-label="允许根目录（每行一个）" value={allowedRootsText} onChange={(event) => setAllowedRootsText(event.target.value)} />
			</label>
			<label className="ref-settings-field">
				<span className="ref-settings-git-label">参数（每行一个）</span>
				<textarea className="ref-settings-search-textarea" aria-label="参数（每行一个）" value={argsText} onChange={(event) => setArgsText(event.target.value)} />
			</label>
			<label className="ref-settings-field">
				<span className="ref-settings-git-label">超时毫秒</span>
				<input className="ref-settings-a-input-full" aria-label="超时毫秒" type="number" value={timeoutText} onChange={(event) => setTimeoutText(event.target.value)} />
			</label>
			<div className="ref-settings-field-row">
				<button type="button" className="ref-settings-agent-new-btn" disabled={startDisabled} onClick={() => void handleStart()}>
					启动
				</button>
				<button type="button" className="ref-settings-agent-new-btn" disabled={loading} onClick={handleRefresh}>
					刷新
				</button>
			</div>
			{loading ? (
				<p className="ref-settings-field-hint" role="status">
					读取中...
				</p>
			) : null}
			{started && !loading && !error ? (
				<div className="ref-settings-plugins-inline-notice" role="status">
					进程已启动
				</div>
			) : null}
			{error ? (
				<div className="ref-settings-plugins-inline-error" role="alert">
					{`操作失败：${error.error}`}
				</div>
			) : null}
			{processes.length > 0 ? (
				<div className="ref-settings-field-row">
					<span className="ref-settings-git-label">活跃进程</span>
					<span className="ref-settings-field-hint">{activeCount}</span>
				</div>
			) : null}
			{processes.map((process) => (
				<div key={process.id} className="ref-settings-field">
					{[
						{ label: '标识', value: process.id },
						{ label: '提供方', value: process.providerId },
						{ label: 'PID', value: process.pid ?? '-' },
						{ label: '状态', value: process.status },
						{ label: '运行中', value: process.running ? '是' : '否' },
						{ label: '命令', value: process.command },
						{ label: '参数', value: process.args.join(' ') || '-' },
						{ label: '运行时长', value: `${process.durationMs} ms` },
					].map((row) => (
						<div key={row.label} className="ref-settings-field-row">
							<span className="ref-settings-git-label">{row.label}</span>
							<span className="ref-settings-field-hint">{row.value}</span>
						</div>
					))}
					{process.running ? (
						<div className="ref-settings-field-row">
							<button type="button" className="ref-settings-agent-new-btn" disabled={loading} onClick={() => void handleStop(process.id)}>
								停止
							</button>
						</div>
					) : null}
					{process.stdout ? <pre className="ref-agent-structured-value">{process.stdout}</pre> : null}
					{process.stderr ? <pre className="ref-agent-structured-value">{process.stderr}</pre> : null}
				</div>
			))}
			{data && !loading && processes.length === 0 ? (
				<p className="ref-settings-field-hint" role="status">
					暂无启动记录
				</p>
			) : null}
		</div>
	);
}
