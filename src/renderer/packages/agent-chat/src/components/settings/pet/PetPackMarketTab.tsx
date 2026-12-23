/**
 * 素材包市场 tab：市场清单 + 已装/安装中状态 + 一键安装/卸载/取消。
 *
 * 读写链：本组件 → /ai/petDesktop/pack-market RPC → petPackMarket
 * （下载走下载中心 aria2 通道，来源徽标「素材包」）；安装为后台任务，
 * 进度经 status 轮询刷新；安装完成后桌宠设置快照（packs）自动随推送刷新。
 * 样式复用 ref-settings-agent-card / ref-market-header-btn 共享类与
 * ref-pet-pack-card-* 令牌类（见 features/yuna/styles/index.css）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { NodeIPCServerUrl } from '../../../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../../../vendor/renderer/packages/ide/src/hooks/useRequest';

/** 市场条目视图（与主进程 PetPackMarketView 同构） */
interface PetPackMarketView {
	/** 分包标识 */
	id: string;
	/** 展示名 */
	label: string;
	/** 描述 */
	description: string;
	/** 包含宠物（id + 展示名 + 头像路径） */
	pets: Array<{ id: string; label: string; avatar: string }>;
	/** 是否已安装 */
	installed: boolean;
	/** 安装中 */
	installing: boolean;
}

/** 安装进度（与主进程 PetPackInstallProgress 同构） */
interface PetPackInstallProgress {
	/** 阶段 */
	stage: 'downloading' | 'verifying' | 'extracting' | 'done';
	/** 百分比（downloading 阶段） */
	percent?: number;
	/** 新装宠物 id */
	installedPets?: string[];
	/** 失败原因 */
	error?: string;
}

/** RPC 响应体（与主进程 PetPackMarketResponse 同构） */
interface PetPackMarketResponse {
	ok: boolean;
	error?: string;
	items?: PetPackMarketView[];
	installing?: boolean;
	progress?: PetPackInstallProgress;
}

/** 请求体（action 分派） */
interface PetPackMarketBody {
	action: 'list' | 'install' | 'uninstall' | 'cancel' | 'status';
	packId?: string;
}

/** status 轮询间隔（毫秒；仅存在安装中任务时启用） */
const STATUS_POLL_MS = 800;

/**
 * 素材包市场 tab
 */
export function PetPackMarketTab() {
	/** 市场视图列表 */
	const [items, setItems] = useState<PetPackMarketView[]>([]);
	/** 加载失败标记 */
	const [loadFailed, setLoadFailed] = useState(false);
	/** 各分包最近进度（packId → 进度；status 轮询消费） */
	const [progressMap, setProgressMap] = useState<Record<string, PetPackInstallProgress>>({});
	/** 操作在途分包（按钮 loading；install/uninstall/cancel 共用） */
	const [busyId, setBusyId] = useState('');
	/** 卸载二次确认态（packId → 确认中；再点一次确认） */
	const [confirmId, setConfirmId] = useState('');
	/** list 请求 */
	const [, fetchList] = useRequest<PetPackMarketResponse, PetPackMarketBody>(
		{ url: NodeIPCServerUrl.PetPackMarket, method: 'post', data: { action: 'list' } },
		{ manual: true },
	);
	/** 操作请求（install/uninstall/cancel/status 共用通道，data 由调用时给全量） */
	const [, fetchAction] = useRequest<PetPackMarketResponse, PetPackMarketBody>(
		{ url: NodeIPCServerUrl.PetPackMarket, method: 'post' },
		{ manual: true },
	);
	/** 轮询定时器引用（安装存在时启用） */
	const pollTimerRef = useRef<number | null>(null);

	/** 拉取市场清单（挂载与操作完成后刷新） */
	const refresh = useCallback(() => {
		fetchList({ data: { action: 'list' } })
			.then((response) => {
				if (response.data?.ok && Array.isArray(response.data.items)) {
					setItems(response.data.items);
					setLoadFailed(false);
				} else {
					setLoadFailed(true);
				}
			})
			.catch(() => setLoadFailed(true));
	}, [fetchList]);

	/** 挂载拉取清单 */
	useEffect(() => {
		refresh();
	}, [refresh]);

	/** status 单次轮询（安装中续排下一次；终态刷新列表） */
	const pollStatusOnce = useCallback(() => {
		/** 当前安装中分包 id */
		const installingId = items.find((item) => item.installing)?.id;
		if (!installingId) {
			pollTimerRef.current = null;
			return;
		}
		fetchAction({ data: { action: 'status', packId: installingId } })
			.then((response) => {
				if (response.data?.ok) {
					const progress = response.data.progress;
					if (progress) {
						setProgressMap((prev) => ({ ...prev, [installingId]: progress }));
					}
					if (response.data.installing) {
						pollTimerRef.current = window.setTimeout(pollStatusOnce, STATUS_POLL_MS);
					} else {
						pollTimerRef.current = null;
						refresh();
					}
				} else {
					pollTimerRef.current = null;
				}
			})
			.catch(() => {
				pollTimerRef.current = null;
			});
	}, [items, fetchAction, refresh]);

	/** 安装中任务存在时启动轮询（列表变化驱动；无任务清定时器） */
	useEffect(() => {
		/** 是否存在安装中分包 */
		const hasInstalling = items.some((item) => item.installing);
		if (hasInstalling && pollTimerRef.current === null) {
			pollTimerRef.current = window.setTimeout(pollStatusOnce, STATUS_POLL_MS);
		}
		if (!hasInstalling && pollTimerRef.current !== null) {
			window.clearTimeout(pollTimerRef.current);
			pollTimerRef.current = null;
		}
	}, [items, pollStatusOnce]);

	/** 卸载清定时器 */
	useEffect(
		() => () => {
			if (pollTimerRef.current) {
				window.clearTimeout(pollTimerRef.current);
			}
		},
		[],
	);

	/** 安装/卸载/取消操作（按钮 loading + 完成后刷新列表） */
	const handleAction = useCallback(
		(action: 'install' | 'uninstall' | 'cancel', packId: string) => {
			setBusyId(packId);
			fetchAction({ data: { action, packId } })
				.then((response) => {
					// info install 受理成功后本地立即置安装中（list 刷新前先行反馈）
					if (action === 'install' && response.data?.ok) {
						setItems((prev) =>
							prev.map((item) => (item.id === packId ? { ...item, installing: true } : item)),
						);
					}
				})
				.catch(() => undefined)
				.finally(() => {
					setBusyId('');
					refresh();
				});
		},
		[fetchAction, refresh],
	);

	/** 卸载按钮点击（首点进确认态，2.6s 后自动复位） */
	const handleUninstallClick = useCallback(
		(packId: string) => {
			if (confirmId === packId) {
				setConfirmId('');
				handleAction('uninstall', packId);
				return;
			}
			setConfirmId(packId);
			window.setTimeout(() => setConfirmId((prev) => (prev === packId ? '' : prev)), 2600);
		},
		[confirmId, handleAction],
	);

	/** 加载失败且无数据时的提示态 */
	if (loadFailed && items.length === 0) {
		return <div className="ref-market-empty">素材包市场加载失败，请稍后重试。</div>;
	}

	return (
		<div className="ref-pet-pack-list">
			{items.map((item) => {
				/** 该分包进度 */
				const progress = progressMap[item.id];
				/** 进行中阶段文案 */
				const stageText =
					progress && progress.stage !== 'done'
						? progress.stage === 'downloading'
							? `下载中 ${Math.round(progress.percent ?? 0)}%`
							: progress.stage === 'verifying'
								? '校验中…'
								: '解压安装中…'
						: '';
				/** 失败文案（终态 error 一次性展示） */
				const errorText = progress?.stage === 'done' && progress.error ? progress.error : '';
				return (
					<div key={item.id} className="ref-settings-agent-card">
						<div className="ref-pet-pack-card-title-row">
							<span className="ref-settings-agent-card-title">{item.label}</span>
							{item.installed && <span className="ref-pet-pack-card-badge">已安装</span>}
						</div>
						<p className="ref-settings-agent-card-desc">{item.description}</p>
						<div className="ref-pet-pack-card-tags">
							{item.pets.map((pet) => (
								<span key={pet.id} className="ref-pet-pack-card-tag">
									{pet.label}
								</span>
							))}
						</div>
						{stageText && <p className="ref-pet-pack-progress">{stageText}</p>}
						{errorText && <p className="ref-pet-pack-progress">{errorText}</p>}
						<div className="ref-pet-pack-card-actions">
							<button
								type="button"
								className="ref-market-header-btn"
								disabled={busyId === item.id || item.installing || item.installed}
								onClick={() => handleAction('install', item.id)}
							>
								{item.installing ? '安装中…' : item.installed ? '已安装' : '安装'}
							</button>
							{item.installing && (
								<button
									type="button"
									className="ref-market-header-btn"
									disabled={busyId === item.id}
									onClick={() => handleAction('cancel', item.id)}
								>
									取消
								</button>
							)}
							{item.installed && !item.installing && (
								<button
									type="button"
									className="ref-market-header-btn"
									disabled={busyId === item.id}
									onClick={() => handleUninstallClick(item.id)}
								>
									{confirmId === item.id ? '确认卸载？' : '卸载'}
								</button>
							)}
						</div>
					</div>
				);
			})}
			{items.length === 0 && !loadFailed && (
				<div className="ref-market-empty">暂无可用素材包。</div>
			)}
		</div>
	);
}
