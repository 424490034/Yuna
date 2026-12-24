/**
 * SettingsDebugAdaptersPanel：调试适配器引导区块。
 *
 * 只做只读探测与安装引导：展示内置适配器名称/命令/可用性/支持语言，
 * 不可用时给出结构化安装方式（包管理器命令可复制、下载地址可打开），
 * 不提供自动安装；不改变任何既有 LSP 设置面板行为。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import { useDapAdapters } from '../../../apis/dapAdapters';
import type { DapAdapterInstallKind } from '../../../apis/dapAdapters';
import { readYunaQueryText } from '../../../utils/yunaQueryParams';
import * as S from './debugAdaptersPanel.styles';

/** shell 通信接口 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 组件入参 */
interface Props {
	/** shell 通道（缺失时禁用复制 / 打开操作） */
	shell: ShellApi | null;
}

/** 剪贴板写入响应 */
interface ClipboardResp {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
}

/** 安装方式文案键 */
const KIND_KEYS: Record<DapAdapterInstallKind, string> = {
	package: 'settings.debugAdapters.kind.package',
	toolchain: 'settings.debugAdapters.kind.toolchain',
	download: 'settings.debugAdapters.kind.download',
	unknown: 'settings.debugAdapters.kind.unknown',
};

/**
 * 调试适配器区块
 * @param props 组件入参
 * @returns 区块视图
 */
export function SettingsDebugAdaptersPanel({ shell }: Props) {
	const { t } = useI18n();
	// info 仅当窗口声明了 projectPath 时携带 cwd；主进程会再校验绝对路径与目录存在性
	const cwd = useMemo(() => readYunaQueryText('projectPath') || undefined, []);
	const [{ data, loading, error }, refetch] = useDapAdapters(cwd);
	// info 复制成功提示按适配器 id 标记，定时自动复位
	const [copiedId, setCopiedId] = useState<string | null>(null);
	// info 剪贴板 / 外链操作的失败提示（与请求错误分开）
	const [actionError, setActionError] = useState<string | null>(null);
	// info 复制提示复位定时器
	const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (copyTimer.current !== null) {
				clearTimeout(copyTimer.current);
			}
		};
	}, []);

	const items = useMemo(() => data?.adapters ?? [], [data]);
	const recommendedId = data?.recommendedId;
	const availableCount = useMemo(() => items.filter((item) => item.available).length, [items]);
	const errorText = useMemo(() => {
		if (actionError) {
			return actionError;
		}
		return error ? t('settings.debugAdapters.failed') : null;
	}, [actionError, error, t]);

	/** 重新探测本机可用性 */
	const handleRefresh = useCallback(() => {
		setActionError(null);
		void refetch().catch(() => {});
	}, [refetch]);

	/** 复制安装命令（复用既有剪贴板通道） */
	const handleCopy = useCallback(
		async (id: string, command: string) => {
			if (!shell) {
				return;
			}
			try {
				const resp = (await shell.invoke('clipboard:writeText', command)) as ClipboardResp;
				if (!resp?.ok) {
					setActionError(resp?.error ?? t('settings.debugAdapters.copyFailed'));
					return;
				}
				setActionError(null);
				setCopiedId(id);
				if (copyTimer.current !== null) {
					clearTimeout(copyTimer.current);
				}
				copyTimer.current = setTimeout(() => setCopiedId(null), 1600);
			} catch {
				setActionError(t('settings.debugAdapters.copyFailed'));
			}
		},
		[shell, t]
	);

	/** 系统浏览器打开下载地址（复用既有外链通道） */
	const handleOpenUrl = useCallback(
		async (url: string) => {
			if (!shell) {
				return;
			}
			try {
				await shell.invoke('shell:openExternalUrl', url);
				setActionError(null);
			} catch {
				setActionError(t('settings.debugAdapters.openFailed'));
			}
		},
		[shell, t]
	);

	return (
		<S.Panel className="ref-settings-panel" data-testid="settings-debug-adapters-panel">
			<S.Lead>{t('settings.debugAdapters.lead')}</S.Lead>
			<S.Toolbar>
				<S.Button type="button" disabled={loading} aria-busy={loading} onClick={handleRefresh}>
					{loading ? t('settings.debugAdapters.detecting') : t('settings.debugAdapters.refresh')}
				</S.Button>
				{items.length > 0 ? (
					<S.Summary>
						{t('settings.debugAdapters.summary', { available: availableCount, total: items.length })}
					</S.Summary>
				) : null}
			</S.Toolbar>
			{errorText ? <S.ErrorText>{errorText}</S.ErrorText> : null}
			{loading && items.length === 0 ? <S.Muted>{t('settings.debugAdapters.loading')}</S.Muted> : null}
			{!loading && items.length === 0 ? <S.Muted>{t('settings.debugAdapters.empty')}</S.Muted> : null}
			{items.map((item) => {
				const { kind, command: installCommand, url: installUrl, note } = item.install;
				return (
					<S.Card key={item.id} className="ref-settings-agent-card">
						<S.CardHead>
							<S.TitleRow>
								<S.Title>{item.id}</S.Title>
								{recommendedId === item.id ? (
									<S.Recommended>{t('settings.debugAdapters.recommended')}</S.Recommended>
								) : null}
							</S.TitleRow>
							<S.Badge $available={item.available}>
								{item.available
									? t('settings.debugAdapters.available')
									: t('settings.debugAdapters.unavailable')}
							</S.Badge>
						</S.CardHead>
						<S.Field className="ref-settings-git-field">
							<S.FieldLabel>{t('settings.debugAdapters.command')}</S.FieldLabel>
							<S.FieldValue>
								<S.Code>{item.command}</S.Code>
							</S.FieldValue>
						</S.Field>
						{item.available && item.commandPath ? (
							<S.Field className="ref-settings-git-field">
								<S.FieldLabel>{t('settings.debugAdapters.path')}</S.FieldLabel>
								<S.FieldValue>{item.commandPath}</S.FieldValue>
							</S.Field>
						) : null}
						{item.languages.length > 0 ? (
							<S.Field className="ref-settings-git-field">
								<S.FieldLabel>{t('settings.debugAdapters.languages')}</S.FieldLabel>
								<S.FieldValue>{item.languages.join(' / ')}</S.FieldValue>
							</S.Field>
						) : null}
						{item.available ? null : (
							<S.InstallBlock>
								<S.InstallHead>
									<S.FieldLabel>{t('settings.debugAdapters.install')}</S.FieldLabel>
									<S.KindTag>{t(KIND_KEYS[kind])}</S.KindTag>
								</S.InstallHead>
								{installCommand ? (
									<S.InstallRow>
										<S.Code>{installCommand}</S.Code>
										<S.Button
											type="button"
											disabled={!shell}
											onClick={() => {
												void handleCopy(item.id, installCommand);
											}}
										>
											{copiedId === item.id
												? t('settings.debugAdapters.copied')
												: t('settings.debugAdapters.copyCommand')}
										</S.Button>
									</S.InstallRow>
								) : null}
								{installUrl ? (
									<S.InstallRow>
										<S.UrlText>{installUrl}</S.UrlText>
										<S.Button
											type="button"
											disabled={!shell}
											onClick={() => {
												void handleOpenUrl(installUrl);
											}}
										>
											{t('settings.debugAdapters.openUrl')}
										</S.Button>
									</S.InstallRow>
								) : null}
								{note ? <S.Note>{note}</S.Note> : null}
								{!installCommand && !installUrl && !note ? <S.Note>{item.installHint}</S.Note> : null}
							</S.InstallBlock>
						)}
					</S.Card>
				);
			})}
		</S.Panel>
	);
}
