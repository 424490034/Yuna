/**
 * SettingsLanguageServersPanel — 语言服务器管理面板。
 *
 * 设计约束（决策 9）：环境探测结果只用于「是否主动提示下载」，
 * 绝不据此置灰 / 禁用 / 隐藏任何条目；无环境信号的语言同样可下载并完整使用。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import * as S from './SettingsLanguageServersPanel.styles';
import { settingsOverlayConfirm } from './SettingsOverlayShells';
import { SettingsExtensionsCard } from './SettingsExtensionsCard';
import { SettingsExtensionConfigurationCard } from './SettingsExtensionConfigurationCard';
import { LANGUAGE_SERVER_STATUS_KEYS } from './languageServersTypes';
import type { LanguageServerStatus, LanguageServersStatusResp } from './languageServersTypes';

/** shell 通道类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 面板属性 */
type Props = {
	/** shell 通道（缺失时仅展示空态） */
	shell: ShellApi | null;
};

/** 管理动作响应 */
type ManageResp = { ok?: boolean; error?: string } | null;

export function SettingsLanguageServersPanel({ shell }: Props) {
	const { t } = useI18n();
	const [servers, setServers] = useState<LanguageServerStatus[]>([]);
	const [enabled, setEnabled] = useState(false);
	// info 工作区桥开关（实验性）：把 IDE 工作区投射到扩展宿主的语言服务
	const [workspaceBridge, setWorkspaceBridge] = useState(false);
	// info 工作区诊断门（lsp.workspaceDiagnostics）：仅操作者层可改，项目配置不可覆写
	const [workspaceDiagnostics, setWorkspaceDiagnostics] = useState(true);
	const [loading, setLoading] = useState(true);
	const [busyKey, setBusyKey] = useState<string | null>(null);
	const [errorText, setErrorText] = useState<string | null>(null);
	// info shell 经 ref 读取：注册早于 shell 注入，且避免冻结旧闭包
	const shellRef = useRef(shell);
	shellRef.current = shell;

	/** 查询状态（失败保留上次结果，不打断设置页） */
	const refresh = useCallback(async () => {
		const api = shellRef.current;
		if (!api) {
			setLoading(false);
			return;
		}
		try {
			const resp = (await api.invoke('workspace:lsp:manage', { op: 'status' })) as LanguageServersStatusResp | null;
			if (resp?.ok) {
				setServers(resp.servers ?? []);
				setEnabled(resp.enabled === true);
				setWorkspaceBridge(resp.workspaceBridge === true);
				setWorkspaceDiagnostics(resp.workspaceDiagnostics !== false);
			}
		} catch {
			// info 静默：设置页不应因状态查询失败而中断
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	/** 安装中轮询进度与结果 */
	const installing = useMemo(() => servers.some((item) => item.status === 'installing'), [servers]);
	useEffect(() => {
		if (!installing) {
			return undefined;
		}
		const timer = window.setInterval(() => {
			void refresh();
		}, 1000);
		return () => window.clearInterval(timer);
	}, [installing, refresh]);

	/** 执行管理动作并刷新状态 */
	const runManage = useCallback(
		async (payload: Record<string, unknown>, key: string) => {
			const api = shellRef.current;
			if (!api) {
				return;
			}
			setBusyKey(key);
			setErrorText(null);
			try {
				const resp = (await api.invoke('workspace:lsp:manage', payload)) as ManageResp;
				if (!resp?.ok) {
					setErrorText(resp?.error ?? t('settings.languageServers.status.failed'));
				}
			} catch {
				setErrorText(t('settings.languageServers.status.failed'));
			} finally {
				// info 先刷新状态再解除 busy：安装中态先落，避免禁用解除与状态到达之间的连点窗口（服务端另有幂等兜底）
				await refresh();
				setBusyKey(null);
			}
		},
		[refresh, t]
	);

	/** 卸载前统一确认（确认后执行卸载动作） */
	const requestUninstall = useCallback(
		(item: LanguageServerStatus) => {
			settingsOverlayConfirm({
				title: t('settings.languageServers.uninstall'),
				content: t('settings.languageServers.confirmUninstall'),
				okText: t('settings.languageServers.confirm'),
				cancelText: t('settings.languageServers.cancel'),
				danger: true,
				onOk: () => runManage({ op: 'uninstall', id: item.id }, item.id),
			});
		},
		[runManage, t]
	);

	/** 进度百分比（无总长度时为 0，仅显示「下载中」文案） */
	const percentOf = useCallback((item: LanguageServerStatus): number => {
		const total = item.progress?.total ?? 0;
		return total > 0 ? Math.floor(((item.progress?.received ?? 0) / total) * 100) : 0;
	}, []);

	return (
		<S.Panel data-testid="settings-language-servers-panel">
			<S.Lead>{t('settings.languageServers.lead')}</S.Lead>
			<S.SwitchRow>
				<input
					type="checkbox"
					checked={enabled}
					disabled={loading || busyKey === 'master'}
					onChange={(event) => {
						void runManage({ op: 'setEnabled', enabled: event.target.checked }, 'master');
					}}
				/>
				<S.SwitchTitle>{t('settings.languageServers.enable')}</S.SwitchTitle>
				<S.SwitchHint>{t('settings.languageServers.enableHint')}</S.SwitchHint>
			</S.SwitchRow>
			<S.SwitchRow>
				<input
					type="checkbox"
					checked={workspaceBridge}
					disabled={loading || busyKey === 'workspaceBridge'}
					onChange={(event) => {
						void runManage({ op: 'setWorkspaceBridge', enabled: event.target.checked }, 'workspaceBridge');
					}}
				/>
				<S.SwitchTitle>{t('settings.languageServers.workspaceBridge')}</S.SwitchTitle>
				<S.SwitchHint>{t('settings.languageServers.workspaceBridgeHint')}</S.SwitchHint>
			</S.SwitchRow>
			<S.SwitchRow>
				<input
					type="checkbox"
					checked={workspaceDiagnostics}
					disabled={loading || busyKey === 'workspaceDiagnostics'}
					onChange={(event) => {
						void runManage(
							{ op: 'setWorkspaceDiagnostics', enabled: event.target.checked },
							'workspaceDiagnostics',
						);
					}}
				/>
				<S.SwitchTitle>{t('settings.languageServers.workspaceDiagnostics')}</S.SwitchTitle>
				<S.SwitchHint>{t('settings.languageServers.workspaceDiagnosticsHint')}</S.SwitchHint>
			</S.SwitchRow>
			{!enabled ? <S.Muted>{t('settings.languageServers.disabledHint')}</S.Muted> : null}
			{errorText ? <S.ErrorText>{errorText}</S.ErrorText> : null}
			{loading ? <S.Muted>{t('settings.languageServers.loading')}</S.Muted> : null}
			{servers.map((item) => (
				<S.Card key={item.id}>
					<S.CardHead>
						<S.Title>{item.displayName}</S.Title>
						<S.Meta>
							{t(LANGUAGE_SERVER_STATUS_KEYS[item.status])} · v{item.installedVersion || item.version} ·{' '}
							{t('settings.languageServers.license')}: {item.license}
						</S.Meta>
					</S.CardHead>
					{item.present && item.status === 'not-installed' ? (
						<S.Recommended>{t('settings.languageServers.recommended')}</S.Recommended>
					) : null}
					{item.status === 'installing' ? (
						<S.ProgressTrack
							role="progressbar"
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={percentOf(item)}
						>
							<S.ProgressFill $percent={percentOf(item)} />
						</S.ProgressTrack>
					) : null}
					{item.status === 'failed' && item.error ? <S.ErrorText>{item.error}</S.ErrorText> : null}
					{!item.autoDownload ? <S.Muted>{t('settings.languageServers.noDistribution')}</S.Muted> : null}
					<S.Actions>
						{item.autoDownload && item.status !== 'installed' ? (
							<S.Button
								type="button"
								$variant="primary"
								disabled={busyKey === item.id || item.status === 'installing'}
								aria-busy={item.status === 'installing' || busyKey === item.id}
								onClick={() => {
									void runManage({ op: 'install', id: item.id }, item.id);
								}}
							>
								{item.status === 'failed'
									? t('settings.languageServers.retry')
									: item.status === 'installing'
										? t('settings.languageServers.downloading')
										: t('settings.languageServers.download')}
							</S.Button>
						) : null}
						{item.status === 'installed' ? (
							<>
								<S.Button
									type="button"
									disabled={busyKey === item.id}
									onClick={() => {
										void runManage({ op: 'setServerEnabled', id: item.id, enabled: !item.enabled }, item.id);
									}}
								>
									{item.enabled
										? t('settings.languageServers.disableServer')
										: t('settings.languageServers.enableServer')}
								</S.Button>
								<S.Button
									type="button"
									$variant="danger"
									disabled={busyKey === item.id}
									onClick={() => requestUninstall(item)}
								>
									{t('settings.languageServers.uninstall')}
								</S.Button>
							</>
						) : null}
					</S.Actions>
				</S.Card>
			))}
			{/* info 扩展设置归口（P6-1）：总开关 / 启动激活开关 / 市场源 */}
			<SettingsExtensionsCard />
			{/* info 扩展自身配置归口（P6-2）：contributes.configuration 的展示与修改 */}
			<SettingsExtensionConfigurationCard />
		</S.Panel>
	);
}
