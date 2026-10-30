/**
 * SettingsExtensionsSyncSection — 设置页「扩展」卡片内的「从 VS Code 同步」区块。
 *
 * 归口 design 第七节第 6 条：
 * - 主按钮扫描本机 VS Code 默认扩展目录（RPC `extensions:importFromVscode` 不带 dir）；
 * - 「选择目录同步」用于 Cursor / VSCodium / 自定义目录；
 * - 结论如实呈现：导入 / 跳过 / 失败数量 + 跳过与失败逐条原因（不静默丢弃）；
 * - 两阶段进度：复制阶段由主进程广播，加载阶段由宿主运行时逐条发布（x/y + 当前扩展）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import * as S from './SettingsLanguageServersPanel.styles';
import {
	getVscodeSyncInfo,
	parseVscodeSyncImportProgress,
	pickVscodeExtensionsDir,
	syncExtensionsFromVscode,
} from '../../extensions/extensionsClient';
import { notifyExtHostRegistrySync, subscribeExtRegisterProgress } from '../../extensions/extHostNotify';
import type { ExtVscodeSkipReason, ExtVscodeSyncInfo, ExtVscodeSyncProgress, ExtVscodeSyncResult } from '../../extensions/extensionsClient';

/** 把错误转成可展示文案 */
function errorTextOf(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

/** 跳过原因 → 文案键 */
function reasonKey(reason: ExtVscodeSkipReason | undefined): string {
	switch (reason) {
		case 'already-installed':
			return 'extensions.sync.reason.already-installed';
		case 'engine-incompatible':
			return 'extensions.sync.reason.engine-incompatible';
		case 'invalid-manifest':
			return 'extensions.sync.reason.invalid-manifest';
		case 'not-language-extension':
			return 'extensions.sync.reason.not-language-extension';
		default:
			return 'extensions.sync.reason.not-extension-dir';
	}
}

/** 从 VS Code 同步区块 */
export function SettingsExtensionsSyncSection() {
	const { t } = useI18n();
	// info 同步信息（默认目录与宿主引擎版本）
	const [info, setInfo] = useState<ExtVscodeSyncInfo | null>(null);
	// info 同步信息读取失败原因
	const [infoError, setInfoError] = useState<string | null>(null);
	// info 忙碌态：sync（同步中）/ pick（选择目录中）
	const [busy, setBusy] = useState<'sync' | 'pick' | null>(null);
	// info 最近一次同步结论
	const [result, setResult] = useState<ExtVscodeSyncResult | null>(null);
	// info 同步失败原因
	const [error, setError] = useState<string | null>(null);
	// info 复制阶段进度（主进程广播）
	const [importProgress, setImportProgress] = useState<ExtVscodeSyncProgress | null>(null);
	// info 加载阶段进度（宿主运行时逐条发布）
	const [registerProgress, setRegisterProgress] = useState<ExtVscodeSyncProgress | null>(null);

	useEffect(() => {
		let alive = true;
		void getVscodeSyncInfo()
			.then((next) => {
				if (alive) {
					setInfo(next);
					setInfoError(null);
				}
			})
			.catch((err: unknown) => {
				if (alive) {
					setInfoError(errorTextOf(err));
				}
			});
		return () => {
			alive = false;
		};
	}, []);

	// info 复制进度：主进程逐条广播（跨窗口可靠，设置页在 agent 窗口也能看到）
	useEffect(() => {
		const shell = window.yunaShell;
		if (!shell?.subscribeExtensionsInstallProgress) {
			return undefined;
		}
		return shell.subscribeExtensionsInstallProgress((payload) => {
			const progress = parseVscodeSyncImportProgress(payload);
			if (progress) {
				setImportProgress(progress);
			}
		});
	}, []);

	// info 加载进度：宿主注册循环逐条发布（同窗口，编辑器窗口可见）
	useEffect(
		() =>
			subscribeExtRegisterProgress((progress) => {
				setRegisterProgress({ phase: 'register', done: progress.done, total: progress.total, id: progress.id });
			}),
		[]
	);

	/** 执行一次同步（dir 缺省时由主进程用默认目录） */
	const runSync = useCallback(async (dir?: string) => {
		setBusy('sync');
		setError(null);
		setImportProgress(null);
		setRegisterProgress(null);
		try {
			setResult(await syncExtensionsFromVscode(dir));
		} catch (err) {
			setError(errorTextOf(err));
		} finally {
			// info 无论成败都与宿主比对一次：新导入的扩展免重载即可分批激活
			notifyExtHostRegistrySync();
			setBusy(null);
		}
	}, []);

	/** 选择目录后同步（取消选择时不动作） */
	const handlePickDir = useCallback(() => {
		void (async () => {
			setBusy('pick');
			setError(null);
			let dir: string | null = null;
			try {
				dir = await pickVscodeExtensionsDir();
			} catch (err) {
				setError(errorTextOf(err));
			} finally {
				setBusy(null);
			}
			if (dir) {
				await runSync(dir);
			}
		})();
	}, [runSync]);

	/** 跳过与失败明细（逐条：扩展标识 · 原因 · 目录） */
	const detailLines = useMemo(() => {
		if (!result) {
			return [];
		}
		const skipped = result.skipped.map(
			(item) => `${item.id ?? item.directoryName} · ${t(reasonKey(item.reason))} · ${item.dir}`
		);
		const failed = result.failed.map(
			(item) => `${item.id ?? item.directoryName} · ${t('extensions.sync.failedItem', { error: item.error ?? '' })}`
		);
		return [...skipped, ...failed];
	}, [result, t]);

	/** 当前生效的进度（加载阶段优先：它才是耗时大头） */
	const activeProgress = registerProgress ?? importProgress;
	/** 进度百分比 */
	const percent = activeProgress && activeProgress.total > 0 ? (activeProgress.done / activeProgress.total) * 100 : 0;

	return (
		<S.SettingRow>
			<S.Meta>{t('extensions.sync.title')}</S.Meta>
			<S.Muted>{t('extensions.sync.hint')}</S.Muted>
			{infoError ? <S.ErrorText>{t('extensions.sync.infoFailed', { error: infoError })}</S.ErrorText> : null}
			{info ? (
				<>
					<S.Muted>{t('extensions.sync.defaultDir', { dir: info.defaultDir })}</S.Muted>
					<S.Muted>{t('extensions.sync.engine', { version: info.supportedEngine })}</S.Muted>
				</>
			) : null}
			<S.Actions>
				<S.Button
					type="button"
					$variant="primary"
					disabled={busy !== null || !info}
					aria-busy={busy === 'sync'}
					onClick={() => void runSync()}
				>
					{busy === 'sync' ? t('extensions.sync.running') : t('extensions.sync.action')}
				</S.Button>
				<S.Button
					type="button"
					disabled={busy !== null || !info}
					aria-busy={busy === 'pick'}
					onClick={handlePickDir}
				>
					{busy === 'pick' ? t('extensions.sync.picking') : t('extensions.sync.pickDir')}
				</S.Button>
			</S.Actions>
			{activeProgress ? (
				<>
					<S.ProgressTrack data-testid="settings-extensions-sync-progress">
						<S.ProgressFill $percent={percent} />
					</S.ProgressTrack>
					<S.ProgressLabel data-testid="settings-extensions-sync-progress-label">
						{activeProgress.phase === 'register'
							? t('extensions.sync.progressRegister', {
									done: activeProgress.done,
									total: activeProgress.total,
									id: activeProgress.id,
								})
							: t('extensions.sync.progressImport', {
									done: activeProgress.done,
									total: activeProgress.total,
									id: activeProgress.id,
								})}
					</S.ProgressLabel>
				</>
			) : null}
			{error ? <S.ErrorText>{error}</S.ErrorText> : null}
			{result ? (
				<>
					<S.SyncResultRow data-testid="settings-extensions-sync-result">
						{t('extensions.sync.result', {
							imported: result.imported.length,
							skipped: result.skipped.length,
							failed: result.failed.length,
						})}
					</S.SyncResultRow>
					<S.Muted>{t('extensions.sync.scanned', { dir: result.sourceDir, scanned: result.scanned })}</S.Muted>
					{result.scanned === 0 ? <S.Muted>{t('extensions.sync.none')}</S.Muted> : null}
					{result.imported.length > 0 ? <S.Muted>{t('extensions.sync.loadHint')}</S.Muted> : null}
					{detailLines.length > 0 ? (
						<S.SyncDetailList data-testid="settings-extensions-sync-detail">
							{detailLines.map((line, index) => (
								<S.SyncDetailItem key={`${index}-${line}`}>{line}</S.SyncDetailItem>
							))}
						</S.SyncDetailList>
					) : null}
				</>
			) : null}
		</S.SettingRow>
	);
}
