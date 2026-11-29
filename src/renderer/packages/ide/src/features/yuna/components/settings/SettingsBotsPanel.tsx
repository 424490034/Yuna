import {
	type CSSProperties,
	type ReactElement,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import {
	createEmptyBotIntegration,
	type BotIntegrationConfig,
	type BotPlatform,
	type QqAccessMode,
} from '../../types/botSettingsTypes';
import type { AgentSkill } from '../../types/agentSettingsTypes';
import type { UserModelEntry } from '../../utils/modelCatalog';
import { useI18n, type TFunction } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';
import { useBotChannelStatus, type BotChannelState } from '../../hooks/useBotChannelStatus';
import { BotChannelLogDialog } from './bots/BotChannelLogDialog';
import { WechatScanModal } from './bots/WechatScanModal';
import { OneBotConfigSection } from './bots/OneBotConfigSection';
import { OneBotRiskGateModal } from './bots/OneBotRiskGateModal';
import { useAntdStatic } from './codeCli/useAntdStatic';
import { SettingsOverlayDrawer, settingsOverlayConfirm } from './SettingsOverlayShells';
import { checkApprovalRelayRoles } from '../../../../../../../../shared/ide/onebotApprovalRoles';

type Props = {
	value: BotIntegrationConfig[];
	onChange: (next: BotIntegrationConfig[]) => void;
	modelEntries: UserModelEntry[];
	shell: NonNullable<Window['yunaShell']> | null;
};

type EditorMode = 'create' | 'edit';
type BotConnectionUiState =
	| { status: 'loading' }
	| { status: 'done'; ok: boolean; message: string };

/** 可绑定 Agent 项（settings:listBotAgents 响应项） */
type BotAgentOption = {
	id: string;
	name: string;
	permissionMode: string;
};

/** 权限档位展示文案映射 */
const PERMISSION_MODE_LABEL: Record<string, string> = {
	default: '标准',
	acceptEdits: '自动接受编辑',
	auto: '自动',
	plan: '仅规划',
	bypassPermissions: '完全放开',
};

const PLATFORM_META: Record<BotPlatform, { accent: string }> = {
	telegram: { accent: 'var(--void-bot-brand-telegram)' },
	feishu: { accent: 'var(--void-bot-brand-feishu)' },
	qq: { accent: 'var(--void-bot-brand-qq)' },
	wechat: { accent: 'var(--void-bot-brand-wechat)' },
	onebot: { accent: 'var(--void-bot-brand-qq)' },
};

/** 可直接新建的平台清单（onebot 仅经 QQ 卡「进阶功能」入口创建，避免平台下拉/快速开始绕过风险门槛） */
const CREATE_PLATFORM_KEYS = (Object.keys(PLATFORM_META) as BotPlatform[]).filter(
	(platform) => platform !== 'onebot',
);

/** Telegram 平台矢量图标 */
function IconTelegram({ className }: { className?: string }) {
	return (
		<svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
			<path
				d="M21.9 4.6 18.9 19c-.2 1-.8 1.2-1.7.8l-4.6-3.4-2.2 2.1c-.3.3-.5.5-.9.5l.3-4.6L18.3 6c.4-.3-.1-.5-.6-.2L7.3 12.4l-4.5-1.4c-1-.3-1-1 .2-1.4L20.6 3.4c.8-.3 1.5.2 1.3 1.2Z"
				fill="currentColor"
			/>
		</svg>
	);
}

/** 飞书平台矢量图标 */
function IconFeishu({ className }: { className?: string }) {
	return (
		<svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
			<path
				d="M20.3 6.1c-2.2-1.7-5-1.6-7.3.1l-2.6 2H5.9c-.5 0-.8.6-.5 1l2.3 2.7-3.5 3.4c-.3.3-.3.8 0 1.1l1.1 1.1c.3.3.8.3 1.1 0l3.4-3.5 2.7 2.3c.4.3 1 0 1-.5v-4.5l2-2.6c1.7-2.3 1.8-5.1.1-7.3l-.3.4Z"
				fill="currentColor"
			/>
		</svg>
	);
}

/** QQ 平台矢量图标 */
function IconQq({ className }: { className?: string }) {
	return (
		<svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
			<path
				d="M12.2 2.6c-1 0-1.9.4-2.5 1l-2 .1a8 8 0 0 0-4.1 2A9.5 9.5 0 0 0 2 9.2v2.6c0 .7.3 1.3.8 1.7l-.3 2.2c-.1.5.5.9.9.6l2.2-1.6c.6.2 1.2.2 1.8.1l.4.4a8 8 0 0 0-2.2-2.5l-.6-.4c1-1.4 3.5-2.4 6.4-2.4s5.4 1 6.4 2.4l-.6.4a8 8 0 0 0-2.2 2.5l.4-.4c.6.1 1.2.1 1.8-.1l2.2 1.6c.4.3 1-.1.9-.6l-.3-2.2c.5-.4.8-1 .8-1.7V9.2a9.5 9.5 0 0 0-1.6-3.5 8 8 0 0 0-4.1-2l-2-.1c-.6-.6-1.5-1-2.5-1Zm-2.6 3.6a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Zm5.2 0a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Zm.2 3.2c-.4.6-1.1 1-2 1s-1.6-.4-2-1c.9.5 1.9.8 2 .8s1.1-.3 2-.8Zm-4.5 1.4c.6.4 1.4.7 2.3.8v1.6a.6.6 0 0 1-1.1.3l-1.2-2.7Zm6.7 0-1.2 2.7a.6.6 0 0 1-1.1-.3v-1.6c.9-.1 1.7-.4 2.3-.8Z"
				fill="currentColor"
			/>
		</svg>
	);
}

/** 微信平台矢量图标 */
function IconWechat({ className }: { className?: string }) {
	return (
		<svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
			<path
				d="M9.1 3C5.2 3 2 5.6 2 8.8c0 1.8 1 3.4 2.6 4.5l-.7 2.1 2.4-1.2c.6.2 1.2.3 1.9.3h.4a5 5 0 0 1-.2-1.3c0-2.9 2.8-5.3 6.3-5.3h.4C14.5 5.2 12 3 9.1 3ZM6.6 7.1a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Zm4.9 0a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8ZM22 12.6c0-2.7-2.8-4.9-6.1-4.9s-6.1 2.2-6.1 4.9 2.8 4.9 6.1 4.9c.7 0 1.3-.1 1.9-.3l2.1 1.1-.6-1.8c1.6-.9 2.7-2.3 2.7-3.9Zm-8.1-1.4a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6Zm4.1 0a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6Z"
				fill="currentColor"
			/>
		</svg>
	);
}

/** 各平台对应的矢量图标组件 */
const platformIconByPlatform: Record<BotPlatform, (props: { className?: string }) => ReactElement> = {
	telegram: IconTelegram,
	feishu: IconFeishu,
	qq: IconQq,
	wechat: IconWechat,
	onebot: IconQq,
};

function linesFromText(raw: string): string[] {
	return raw
		.split(/\r?\n/)
		.map((item) => item.trim())
		.filter(Boolean);
}

function textFromLines(lines: string[] | undefined): string {
	return (lines ?? []).join('\n');
}

/** 逗号分隔文本 → 字符串数组（兼容中英文逗号，去除空白项） */
function commaListFromText(raw: string): string[] {
	return raw
		.split(/[,，]/)
		.map((item) => item.trim())
		.filter(Boolean);
}

/** 字符串数组 → 逗号分隔文本 */
function commaTextFromList(list: string[] | undefined): string {
	return (list ?? []).join(',');
}

function newBotSkill(): AgentSkill {
	return {
		id:
			typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
				? crypto.randomUUID()
				: `bot-skill-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		name: '',
		description: '',
		slug: '',
		content: '',
		enabled: true,
	};
}

function platformProxyValue(item: BotIntegrationConfig): string {
	switch (item.platform) {
		case 'telegram':
			return item.telegram?.proxyUrl ?? '';
		case 'feishu':
			return item.feishu?.proxyUrl ?? '';
		case 'qq':
			return item.qq?.proxyUrl ?? '';
		case 'wechat':
			return item.wechat?.proxyUrl ?? '';
		default:
			return '';
	}
}

function patchPlatformProxy(item: BotIntegrationConfig, proxyUrl: string): BotIntegrationConfig {
	switch (item.platform) {
		case 'telegram':
			return { ...item, telegram: { ...(item.telegram ?? {}), proxyUrl } };
		case 'feishu':
			return { ...item, feishu: { ...(item.feishu ?? {}), proxyUrl } };
		case 'qq':
			return { ...item, qq: { ...(item.qq ?? {}), proxyUrl } };
		case 'wechat':
			return { ...item, wechat: { ...(item.wechat ?? {}), proxyUrl } };
		default:
			return item;
	}
}

function platformLabel(platform: BotPlatform, t: TFunction): string {
	return t(`settings.bots.platform.${platform}.label`);
}

function platformDescription(platform: BotPlatform, t: TFunction): string {
	return t(`settings.bots.platform.${platform}.description`);
}

function platformAddHint(platform: BotPlatform, t: TFunction): string {
	return t(`settings.bots.platform.${platform}.addHint`);
}

function platformTip(platform: BotPlatform, t: TFunction): string {
	return t(`settings.bots.platform.${platform}.tip`);
}

/** 运行状态 → 文案键后缀（label/color 类名共用） */
function runtimeStateKeySuffix(state: BotChannelState): string {
	switch (state) {
		case 'running':
			return 'running';
		case 'error':
			return 'error';
		default:
			return 'stopped';
	}
}


/** QQ 三档访问选项（open / allowlist / disabled） */
function qqAccessOptions(t: TFunction): Array<{ value: QqAccessMode; label: string }> {
	return (['open', 'allowlist', 'disabled'] as const).map((mode) => ({
		value: mode,
		label: t(`settings.bots.qq.access.option.${mode}`),
	}));
}

/** 更新 QQ 访问档位，保持另一档不变 */
function patchQqAccess(
	item: BotIntegrationConfig,
	kind: 'c2c' | 'group',
	mode: QqAccessMode
): BotIntegrationConfig {
	return {
		...item,
		qq: {
			...(item.qq ?? {}),
			access: {
				c2c: kind === 'c2c' ? mode : (item.qq?.access?.c2c ?? 'open'),
				group: kind === 'group' ? mode : (item.qq?.access?.group ?? 'open'),
			},
		},
	};
}

function ensurePlatformShape(item: BotIntegrationConfig, platform: BotPlatform): BotIntegrationConfig {
	const next: BotIntegrationConfig = {
		...item,
		platform,
		allowedReplyChatIds: item.allowedReplyChatIds ?? [],
		allowedReplyUserIds: item.allowedReplyUserIds ?? [],
		skills: (item.skills ?? []).map((skill) => ({ ...skill })),
		telegram: item.telegram ?? { requireMentionInGroups: true, allowedChatIds: [] },
		feishu: item.feishu
			? {
					...item.feishu,
					allowedChatIds: item.feishu.allowedChatIds ?? [],
					streamingCard: item.feishu.streamingCard ?? true,
			  }
			: { allowedChatIds: [], streamingCard: true },
		qq: item.qq
			? {
					...item.qq,
					allowedChatIds: item.qq.allowedChatIds ?? [],
					ownerIds: item.qq.ownerIds ?? [],
					adminIds: item.qq.adminIds ?? [],
					access: {
						c2c: item.qq.access?.c2c ?? 'open',
						group: item.qq.access?.group ?? 'open',
					},
			  }
			: { allowedChatIds: [], access: { c2c: 'open', group: 'open' } },
		wechat: item.wechat
			? { ...item.wechat, allowedChatIds: item.wechat.allowedChatIds ?? [] }
			: { allowedChatIds: [] },
		onebot: item.onebot
			? {
					...item.onebot,
					allowUsers: item.onebot.allowUsers ?? [],
					allowGroups: item.onebot.allowGroups ?? [],
			  }
			: { enabled: platform === 'onebot', allowUsers: [], allowGroups: [] },
	};
	if (platform === 'telegram' && next.telegram?.requireMentionInGroups === undefined) {
		next.telegram = { ...(next.telegram ?? {}), requireMentionInGroups: true };
	}
	return next;
}

function cloneIntegration(item: BotIntegrationConfig): BotIntegrationConfig {
	return ensurePlatformShape(
		{
			...item,
			allowedReplyChatIds: [...(item.allowedReplyChatIds ?? [])],
			allowedReplyUserIds: [...(item.allowedReplyUserIds ?? [])],
			skills: (item.skills ?? []).map((skill) => ({ ...skill })),
			telegram: item.telegram ? { ...item.telegram, allowedChatIds: [...(item.telegram.allowedChatIds ?? [])] } : undefined,
			feishu: item.feishu
				? {
						...item.feishu,
						allowedChatIds: [...(item.feishu.allowedChatIds ?? [])],
						streamingCard: item.feishu.streamingCard ?? true,
				  }
				: undefined,
			qq: item.qq
				? {
						...item.qq,
						allowedChatIds: [...(item.qq.allowedChatIds ?? [])],
						ownerIds: [...(item.qq.ownerIds ?? [])],
						adminIds: [...(item.qq.adminIds ?? [])],
						access: item.qq.access ? { ...item.qq.access } : undefined,
				  }
				: undefined,
			wechat: item.wechat
				? { ...item.wechat, allowedChatIds: [...(item.wechat.allowedChatIds ?? [])] }
				: undefined,
			onebot: item.onebot
				? {
						...item.onebot,
						allowUsers: [...(item.onebot.allowUsers ?? [])],
						allowGroups: [...(item.onebot.allowGroups ?? [])],
						mentionAliases: [...(item.onebot.mentionAliases ?? [])],
						ownerIds: [...(item.onebot.ownerIds ?? [])],
						adminIds: [...(item.onebot.adminIds ?? [])],
				  }
				: undefined,
		},
		item.platform
	);
}

function createBotForPlatform(platform: BotPlatform, t: TFunction): BotIntegrationConfig {
	return ensurePlatformShape(
		{
			...createEmptyBotIntegration(),
			platform,
			name: `${platformLabel(platform, t)} ${t('settings.nav.bots')}`,
			defaultMode: 'agent',
			enabled: true,
		},
		platform
	);
}

function countAllowedChats(item: BotIntegrationConfig): number {
	return item.allowedReplyChatIds?.length ?? 0;
}

function countAllowedUsers(item: BotIntegrationConfig): number {
	return item.allowedReplyUserIds?.length ?? 0;
}

function countEnabledSkills(item: BotIntegrationConfig): number {
	return (item.skills ?? []).filter((skill) => skill.enabled !== false && skill.content?.trim()).length;
}

function modelLabel(modelId: string | undefined, modelEntries: UserModelEntry[], t: TFunction): string {
	if (!modelId) {
		return t('settings.bots.option.notSet');
	}
	const entry = modelEntries.find((item) => item.id === modelId);
	return (entry?.displayName ?? '').trim() || entry?.requestName || modelId;
}

function botCardSummary(item: BotIntegrationConfig, t: TFunction): { chats: string; users: string; prompt: string; skills: string } {
	const chatCount = countAllowedChats(item);
	const userCount = countAllowedUsers(item);
	const skillCount = countEnabledSkills(item);
	return {
		chats: chatCount > 0 ? t('settings.bots.summary.groupsScoped', { count: chatCount }) : t('settings.bots.summary.groupsAll'),
		users: userCount > 0 ? t('settings.bots.summary.usersScoped', { count: userCount }) : t('settings.bots.summary.usersAll'),
		prompt: item.systemPrompt?.trim()
			? t('settings.bots.summary.promptCustom')
			: t('settings.bots.summary.promptDefault'),
		skills:
			skillCount > 0
				? t('settings.bots.summary.skillsConfigured', { count: skillCount })
				: t('settings.bots.summary.skillsEmpty'),
	};
}

function platformIcon(platform: BotPlatform): ReactNode {
	const Icon = platformIconByPlatform[platform];
	return <Icon className="ref-settings-bot-platform-image" />;
}

function formatDurationShort(ms: number, language: 'en' | 'zh-CN'): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	if (language === 'en') {
		if (hours >= 1) return `${hours}h ${minutes}m`;
		return `${minutes}m`;
	}
	if (hours >= 1) return `${hours} 小时 ${minutes} 分`;
	return `${minutes} 分钟`;
}

type FeishuAuthSectionProps = {
	t: TFunction;
	draft: BotIntegrationConfig;
	onChangeDraft: (next: BotIntegrationConfig) => void;
	shell: NonNullable<Window['yunaShell']>;
};

function FeishuAuthSection({ t, draft, onChangeDraft, shell }: FeishuAuthSectionProps) {
	const { locale } = useI18n();
	const language: 'en' | 'zh-CN' = locale === 'en' ? 'en' : 'zh-CN';
	const [callbackUrls, setCallbackUrls] = useState<string[]>([]);
	const [running, setRunning] = useState(false);
	const [error, setError] = useState<string>('');
	const [, forceTick] = useState(0);

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			try {
				const r = (await shell.invoke('feishu:getCallbackUrls')) as { urls?: string[] } | undefined;
				if (!cancelled && Array.isArray(r?.urls)) {
					setCallbackUrls(r!.urls!);
				}
			} catch {
				/* ignore */
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [shell]);

	useEffect(() => {
		const interval = setInterval(() => forceTick((n) => n + 1), 30_000);
		return () => clearInterval(interval);
	}, []);

	// info 凭证静默续签：临期/过期且有 refresh token 时自动续签一次（结果回写 draft）
	const autoRefreshKeyRef = useRef('');
	const feishu = draft.feishu;
	const autoRefreshToken = feishu?.userRefreshToken?.trim() ?? '';
	const autoExpiresAt = feishu?.userAccessTokenExpiresAt ?? 0;
	useEffect(() => {
		if (!autoRefreshToken || autoExpiresAt <= 0) {
			return;
		}
		// info 60s 边距：临期或已过期均触发（与主进程续签边距语义一致）
		if (autoExpiresAt - Date.now() > 60_000) {
			return;
		}
		const key = `${draft.id}:${autoExpiresAt}`;
		if (autoRefreshKeyRef.current === key) {
			return;
		}
		autoRefreshKeyRef.current = key;
		void (async () => {
			try {
				const r = (await shell.invoke('feishu:ensureFreshUserToken', {
					integrationId: draft.id,
				})) as { ok?: boolean; refreshed?: boolean } | undefined;
				if (r?.ok && r?.refreshed) {
					const fresh = (await shell.invoke('settings:get')) as {
						bots?: { integrations?: BotIntegrationConfig[] };
					} | undefined;
					const updated = (fresh?.bots?.integrations ?? []).find((i) => i.id === draft.id);
					if (updated) {
						onChangeDraft({ ...draft, feishu: { ...(updated.feishu ?? {}) } });
					}
				}
			} catch {
				/* 续签失败静默保留旧凭证（面板继续显示过期态） */
			}
		})();
	}, [draft, shell, onChangeDraft, autoRefreshToken, autoExpiresAt]);

	const expiresAt = draft.feishu?.userAccessTokenExpiresAt ?? 0;
	const hasToken = Boolean(draft.feishu?.userAccessToken);
	const now = Date.now();
	const expired = hasToken && expiresAt > 0 && expiresAt < now;
	const remaining = expiresAt > now ? expiresAt - now : 0;
	const authorizedName = draft.feishu?.userAuthorizedName?.trim() ?? '';
	const canAuthorize = Boolean(draft.feishu?.appId?.trim() && draft.feishu?.appSecret?.trim());

	let statusText = t('settings.bots.feishuAuth.none');
	if (hasToken) {
		if (expired) {
			statusText = t('settings.bots.feishuAuth.expired');
		} else {
			const duration = remaining > 0 ? formatDurationShort(remaining, language) : '?';
			statusText = authorizedName
				? t('settings.bots.feishuAuth.activeAs', { name: authorizedName, duration })
				: t('settings.bots.feishuAuth.active', { duration });
		}
	}

	const handleAuthorize = async () => {
		setError('');
		setRunning(true);
		try {
			const result = (await shell.invoke('feishu:runOauth', { integrationId: draft.id })) as {
				ok?: boolean;
				expiresAtMs?: number;
				openId?: string;
				name?: string;
				error?: string;
				message?: string;
			};
			if (result?.ok) {
				const fresh = (await shell.invoke('settings:get')) as { bots?: { integrations?: BotIntegrationConfig[] } } | undefined;
				const updated = (fresh?.bots?.integrations ?? []).find((i) => i.id === draft.id);
				if (updated) {
					onChangeDraft({ ...draft, feishu: { ...(updated.feishu ?? {}) } });
				}
			} else {
				setError(t('settings.bots.feishuAuth.error', { message: result?.message ?? result?.error ?? 'unknown' }));
			}
		} catch (e) {
			setError(t('settings.bots.feishuAuth.error', { message: e instanceof Error ? e.message : String(e) }));
		} finally {
			setRunning(false);
		}
	};

	const handleCancel = async () => {
		try {
			await shell.invoke('feishu:cancelOauth', { integrationId: draft.id });
		} catch {
			/* ignore */
		}
		setRunning(false);
	};

	const handleDisconnect = async () => {
		try {
			await shell.invoke('feishu:disconnect', { integrationId: draft.id });
			onChangeDraft({
				...draft,
				feishu: {
					...(draft.feishu ?? {}),
					userAccessToken: '',
					userRefreshToken: '',
					userAccessTokenExpiresAt: 0,
					userAuthorizedOpenId: '',
					userAuthorizedName: '',
				},
			});
		} catch {
			/* ignore */
		}
	};

	return (
		<div className="ref-settings-field ref-settings-a-span-all">
			<span>{t('settings.bots.field.feishuAuth')}</span>
			<div className="ref-settings-a-bot-auth-row">
				<span
					className={`ref-settings-a-bot-auth-badge${
						hasToken && !expired ? ' is-ok' : expired ? ' is-expired' : ''
					}`}
				>
					{statusText}
				</span>
				{!running ? (
					<button
						type="button"
						className="ref-settings-bot-modal-btn is-primary"
						onClick={handleAuthorize}
						disabled={!canAuthorize}
					>
						{t('settings.bots.feishuAuth.button')}
					</button>
				) : (
					<>
						<span className="ref-settings-a-bot-auth-running">{t('settings.bots.feishuAuth.buttonRunning')}</span>
						<button type="button" className="ref-settings-bot-modal-btn is-ghost" onClick={handleCancel}>
							{t('settings.bots.feishuAuth.cancel')}
						</button>
					</>
				)}
				{hasToken && !running ? (
					<button type="button" className="ref-settings-bot-modal-btn is-ghost" onClick={handleDisconnect}>
						{t('settings.bots.feishuAuth.disconnect')}
					</button>
				) : null}
			</div>
			{error ? (
				<p className="ref-settings-field-hint is-error">
					{error}
				</p>
			) : null}
			<p className="ref-settings-field-hint">
				{t('settings.bots.feishuAuth.hintIntro')}
				<br />
				{callbackUrls.map((url) => (
					<code key={url} className="ref-settings-a-callback-url">
						{url}
					</code>
				))}
			</p>
			<p className="ref-settings-field-hint">{t('settings.bots.feishuAuth.hintScopes')}</p>
		</div>
	);
}

type BotEditorModalProps = {
	t: TFunction;
	mode: EditorMode;
	draft: BotIntegrationConfig;
	modelEntries: UserModelEntry[];
	agentOptions: BotAgentOption[];
	shell: NonNullable<Window['yunaShell']> | null;
	/** OneBot 风险门槛是否已确认（本次编辑会话级） */
	riskAcknowledged: boolean;
	/** 唤起 OneBot 风险确认弹框 */
	onRequestRiskAck: () => void;
	onChangeDraft: (next: BotIntegrationConfig) => void;
	onClose: () => void;
	onSave: () => void;
};

function BotEditorModal(props: BotEditorModalProps) {
	const { t, mode, draft, modelEntries, agentOptions, shell, riskAcknowledged, onRequestRiskAck, onChangeDraft, onClose, onSave } = props;
	const { message } = useAntdStatic();
	const firstInputRef = useRef<HTMLInputElement | null>(null);
	const [importingSkill, setImportingSkill] = useState(false);
	// info 微信扫码弹窗开关
	const [wechatScanOpen, setWechatScanOpen] = useState(false);
	// info 技能子编辑抽屉（嵌套抽屉，保存后才写回草稿）
	const [skillEditor, setSkillEditor] = useState<{ skill: AgentSkill; isNew: boolean } | null>(null);
	// info OneBot 进阶配置嵌套抽屉开关
	const [onebotOpen, setOnebotOpen] = useState(false);
	// info 微信已登录判定（凭据存在即视为已登录）
	const hasWechatToken = Boolean(draft.wechat?.botToken?.trim());
	// info 断开登录回调（shell 在闭包内取用）
	const onDisconnect = useCallback(
		async (target: BotIntegrationConfig, apply: (next: BotIntegrationConfig) => void) => {
			const botId = target.wechat?.botId?.trim() ?? '';
			if (botId && shell) {
				await shell.invoke('settings:wechatBotDisconnect', { botId }).catch(() => undefined);
			}
			apply({
				...target,
				wechat: { ...(target.wechat ?? {}), botToken: '', userId: '', botId: '' },
			});
		},
		[shell]
	);
	const modelOptions = useMemo(
		() =>
			[{ value: '', label: t('settings.bots.option.notSet') }].concat(
				modelEntries.map((item) => ({
					value: item.id,
					label: (item.displayName ?? '').trim() || item.requestName || item.id,
				}))
			),
		[modelEntries, t]
	);
	// info Agent 下拉：展示名称 + 无头会话下的安全档位，便于用户预判机器人权限边界
	const agentSelectOptions = useMemo(
		() =>
			[{ value: '', label: t('settings.bots.option.notSet') }].concat(
				agentOptions.map((item) => ({
					value: item.id,
					label: `${item.name} · ${PERMISSION_MODE_LABEL[item.permissionMode] ?? item.permissionMode}`,
				}))
			),
		[agentOptions, t]
	);
	useEffect(() => {
		const timer = window.setTimeout(() => firstInputRef.current?.focus(), 40);
		return () => {
			window.clearTimeout(timer);
		};
	}, []);

	const patchDraft = (patch: Partial<BotIntegrationConfig>) => onChangeDraft({ ...draft, ...patch });

	// 新增技能：打开空白技能编辑抽屉
	const openNewSkillEditor = () => setSkillEditor({ skill: newBotSkill(), isNew: true });
	// 编辑技能：打开技能编辑抽屉（浅拷贝避免直接改动草稿）
	const openSkillEditor = (skill: AgentSkill) => setSkillEditor({ skill: { ...skill }, isNew: false });
	// 更新技能草稿
	const patchSkillDraft = (patch: Partial<AgentSkill>) => {
		setSkillEditor((prev) => (prev ? { ...prev, skill: { ...prev.skill, ...patch } } : prev));
	};
	// 关闭技能编辑抽屉（丢弃草稿）
	const closeSkillEditor = () => setSkillEditor(null);
	// 保存技能编辑抽屉：新建追加，编辑替换
	const saveSkillEditor = () => {
		if (!skillEditor) {
			return;
		}
		const nextSkill = skillEditor.skill;
		const list = draft.skills ?? [];
		const next = skillEditor.isNew
			? [...list, nextSkill]
			: list.map((skill) => (skill.id === nextSkill.id ? nextSkill : skill));
		patchDraft({ skills: next });
		setSkillEditor(null);
	};
	const removeSkill = (id: string) => {
		patchDraft({
			skills: (draft.skills ?? []).filter((skill) => skill.id !== id),
		});
		setSkillEditor((prev) => (prev?.skill.id === id ? null : prev));
	};
	const importSkillFolder = async () => {
		if (!shell || importingSkill) {
			return;
		}
		setImportingSkill(true);
		try {
			const result = (await shell.invoke('settings:importBotSkillFolder')) as
				| {
						ok?: boolean;
						canceled?: boolean;
						error?: string;
						skill?: Pick<AgentSkill, 'name' | 'description' | 'slug' | 'content'>;
				  }
				| undefined;
			if (result?.ok && result.skill) {
				patchDraft({
					skills: [
						...(draft.skills ?? []),
						{
							...newBotSkill(),
							...result.skill,
							enabled: true,
						},
					],
				});
				return;
			}
			if (result?.canceled) {
				return;
			}
			if (result?.error === 'missing-skill-md') {
				message.error(t('settings.bots.importSkill.missingSkillMd'));
				return;
			}
			if (result?.error === 'invalid-skill') {
				message.error(t('settings.bots.importSkill.invalidSkill'));
				return;
			}
			message.error(result?.error ? String(result.error) : t('settings.bots.importSkill.failed'));
		} catch (error) {
			message.error(error instanceof Error ? error.message : t('settings.bots.importSkill.failed'));
		} finally {
			setImportingSkill(false);
		}
	};

	// info 技能导入进行中拦截关闭：Esc / 取消均不生效，避免导入结果写回已关闭的编辑器
	const handleRequestClose = useCallback(() => {
		if (importingSkill) {
			return;
		}
		onClose();
	}, [importingSkill, onClose]);

	return (
		<>
			<SettingsOverlayDrawer
				open
				width={720}
				title={
					<div className="ref-settings-bot-modal-head-main">
						<div className="ref-settings-bot-modal-mark">{platformIcon(draft.platform)}</div>
						<div>
							<div className="ref-settings-bot-modal-kicker">
								{mode === 'create' ? t('settings.bots.modal.create') : t('settings.bots.modal.edit')}
							</div>
							<h3 className="ref-settings-bot-modal-title">
								{draft.name.trim() || `${platformLabel(draft.platform, t)} ${t('settings.nav.bots')}`}
							</h3>
							<p className="ref-settings-bot-modal-subtitle">{platformDescription(draft.platform, t)}</p>
						</div>
					</div>
				}
				onClose={handleRequestClose}
				footer={
					<div className="ref-settings-bot-modal-foot">
						<button type="button" className="ref-settings-bot-modal-btn is-ghost" onClick={handleRequestClose} disabled={importingSkill}>
							{t('common.cancel')}
						</button>
						<button type="button" className="ref-settings-bot-modal-btn is-primary" onClick={onSave}>
							{mode === 'create' ? t('settings.bots.modal.createCta') : t('settings.bots.modal.saveCta')}
						</button>
					</div>
				}
			>
				<div className="ref-settings-bot-modal-body">
					<section className="ref-settings-bot-section">
						<div className="ref-settings-bots-section-head">
							<div>
								<div className="ref-settings-bots-section-kicker">{t('settings.bots.section.basics.kicker')}</div>
								<h5 className="ref-settings-bots-section-title">{t('settings.bots.section.basics.title')}</h5>
							</div>
							<p className="ref-settings-bots-section-copy">
								{t('settings.bots.section.basics.copy')}
							</p>
						</div>
						<div className="ref-settings-bot-grid ref-settings-bot-grid--runtime">
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.name')}</span>
								<input
									ref={firstInputRef}
									type="text"
									value={draft.name}
									onChange={(event) => patchDraft({ name: event.target.value })}
									placeholder={t('settings.bots.placeholder.name')}
								/>
							</label>
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.platform')}</span>
								<VoidSelect
									value={draft.platform}
									onChange={(next) => onChangeDraft(ensurePlatformShape(draft, next as BotPlatform))}
									options={CREATE_PLATFORM_KEYS.map((platform) => ({
										value: platform,
										label: platformLabel(platform, t),
									}))}
									ariaLabel={t('settings.bots.field.platform')}
								/>
							</label>
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.defaultModel')}</span>
								<VoidSelect
									value={draft.defaultModelId ?? ''}
									onChange={(next) => patchDraft({ defaultModelId: String(next ?? '') })}
									options={modelOptions}
									ariaLabel={t('settings.bots.field.defaultModel')}
								/>
							</label>
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.agent')}</span>
								<VoidSelect
									value={draft.agentId ?? ''}
									onChange={(next) => patchDraft({ agentId: String(next ?? '') })}
									options={agentSelectOptions}
									ariaLabel={t('settings.bots.field.agent')}
								/>
								<p className="ref-settings-field-hint">{t('settings.bots.hint.agent')}</p>
							</label>
						</div>
					</section>

					<section className="ref-settings-bot-section">
						<div className="ref-settings-bots-section-head">
							<div>
								<div className="ref-settings-bots-section-kicker">{t('settings.bots.section.reply.kicker')}</div>
								<h5 className="ref-settings-bots-section-title">{t('settings.bots.section.reply.title')}</h5>
							</div>
							<p className="ref-settings-bots-section-copy">{t('settings.bots.section.reply.copy')}</p>
						</div>
						<div className="ref-settings-bot-grid">
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.allowedChats')}</span>
								<textarea
									value={textFromLines(draft.allowedReplyChatIds)}
									onChange={(event) => patchDraft({ allowedReplyChatIds: linesFromText(event.target.value) })}
									placeholder={t('settings.bots.placeholder.allowedChatGroup')}
								/>
								<p className="ref-settings-field-hint">
									{t('settings.bots.hint.allowedChatGroup')}
								</p>
							</label>
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.allowedUsers')}</span>
								<textarea
									value={textFromLines(draft.allowedReplyUserIds)}
									onChange={(event) => patchDraft({ allowedReplyUserIds: linesFromText(event.target.value) })}
									placeholder={t('settings.bots.placeholder.allowedUsers')}
								/>
								<p className="ref-settings-field-hint">{t('settings.bots.hint.allowedUsers')}</p>
							</label>
						</div>
					</section>

					<section className="ref-settings-bot-section">
						<div className="ref-settings-bots-section-head">
							<div>
								<div className="ref-settings-bots-section-kicker">{t('settings.bots.section.orchestration.kicker')}</div>
								<h5 className="ref-settings-bots-section-title">{t('settings.bots.section.orchestration.title')}</h5>
							</div>
							<p className="ref-settings-bots-section-copy">{t('settings.bots.section.orchestration.copy')}</p>
						</div>
						<div className="ref-settings-bot-grid">
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.orchestrationEnabled')}</span>
								<div className="ref-settings-bot-segment">
									<button
										type="button"
										className={`ref-settings-bot-segment-btn ${draft.orchestrationEnabled !== false ? 'is-active' : ''}`}
										onClick={() => patchDraft({ orchestrationEnabled: true })}
									>
										{t('settings.bots.switch.on')}
									</button>
									<button
										type="button"
										className={`ref-settings-bot-segment-btn ${draft.orchestrationEnabled === false ? 'is-active' : ''}`}
										onClick={() => patchDraft({ orchestrationEnabled: false })}
									>
										{t('settings.bots.switch.off')}
									</button>
								</div>
								<p className="ref-settings-field-hint">{t('settings.bots.hint.orchestrationEnabled')}</p>
							</label>
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.supervisorWorkspace')}</span>
								<input
									value={draft.supervisorWorkspaceRoot ?? ''}
									onChange={(event) => patchDraft({ supervisorWorkspaceRoot: event.target.value })}
									placeholder={t('settings.bots.placeholder.supervisorWorkspace')}
								/>
								<p className="ref-settings-field-hint">{t('settings.bots.hint.supervisorWorkspace')}</p>
							</label>
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.orchestrationWait')}</span>
								<input
									type="number"
									min={0}
									max={300}
									value={draft.orchestrationWaitSeconds ?? 30}
									onChange={(event) =>
										patchDraft({
											orchestrationWaitSeconds: Math.max(
												0,
												Math.min(300, Number(event.target.value) || 0),
											),
										})
									}
								/>
								<p className="ref-settings-field-hint">{t('settings.bots.hint.orchestrationWait')}</p>
							</label>
						</div>
					</section>

					<section className="ref-settings-bot-section">
						<div className="ref-settings-bots-section-head">
							<div>
								<div className="ref-settings-bots-section-kicker">{platformLabel(draft.platform, t)}</div>
								<h5 className="ref-settings-bots-section-title">{t('settings.bots.section.connection.title')}</h5>
							</div>
							<p className="ref-settings-bots-section-copy">{platformTip(draft.platform, t)}</p>
						</div>

						{draft.platform === 'telegram' ? (
							<div className="ref-settings-bot-platform-stack">
								<label className="ref-settings-field">
									<span>{t('settings.bots.field.botToken')}</span>
									<input
										type="password"
										value={draft.telegram?.botToken ?? ''}
										onChange={(event) =>
											onChangeDraft({
												...draft,
												telegram: { ...(draft.telegram ?? {}), botToken: event.target.value },
											})
										}
										placeholder="123456:ABC..."
									/>
								</label>
								<div className="ref-settings-bot-preference-card">
									<div className="ref-settings-bot-preference-copy">
										<strong>{t('settings.bots.telegram.policy.title')}</strong>
										<p>{t('settings.bots.telegram.policy.desc')}</p>
									</div>
									<div className="ref-settings-bot-segment">
										<button
											type="button"
											className={`ref-settings-bot-segment-btn ${draft.telegram?.requireMentionInGroups !== false ? 'is-active' : ''}`}
											onClick={() =>
												onChangeDraft({
													...draft,
													telegram: { ...(draft.telegram ?? {}), requireMentionInGroups: true },
												})
											}
										>
											<span>{t('settings.bots.telegram.policy.mentionOnly')}</span>
											<small>{t('settings.bots.telegram.policy.mentionOnlyHint')}</small>
										</button>
										<button
											type="button"
											className={`ref-settings-bot-segment-btn ${draft.telegram?.requireMentionInGroups === false ? 'is-active' : ''}`}
											onClick={() =>
												onChangeDraft({
													...draft,
													telegram: { ...(draft.telegram ?? {}), requireMentionInGroups: false },
												})
											}
										>
											<span>{t('settings.bots.telegram.policy.direct')}</span>
											<small>{t('settings.bots.telegram.policy.directHint')}</small>
										</button>
									</div>
								</div>
							</div>
						) : null}

						{draft.platform === 'feishu' ? (
							<div className="ref-settings-bot-grid">
								<label className="ref-settings-field">
									<span>{t('settings.bots.field.appId')}</span>
									<input
										type="text"
										value={draft.feishu?.appId ?? ''}
										onChange={(event) =>
											onChangeDraft({
												...draft,
												feishu: { ...(draft.feishu ?? {}), appId: event.target.value },
											})
										}
									/>
								</label>
								<label className="ref-settings-field">
									<span>{t('settings.bots.field.appSecret')}</span>
									<input
										type="password"
										value={draft.feishu?.appSecret ?? ''}
										onChange={(event) =>
											onChangeDraft({
												...draft,
												feishu: { ...(draft.feishu ?? {}), appSecret: event.target.value },
											})
										}
									/>
								</label>
								<label className="ref-settings-field">
									<span>{t('settings.bots.field.encryptKey')}</span>
									<input
										type="password"
										value={draft.feishu?.encryptKey ?? ''}
										onChange={(event) =>
											onChangeDraft({
												...draft,
												feishu: { ...(draft.feishu ?? {}), encryptKey: event.target.value },
											})
										}
									/>
								</label>
								<label className="ref-settings-field">
									<span>{t('settings.bots.field.verificationToken')}</span>
									<input
										type="password"
										value={draft.feishu?.verificationToken ?? ''}
										onChange={(event) =>
											onChangeDraft({
												...draft,
												feishu: { ...(draft.feishu ?? {}), verificationToken: event.target.value },
											})
										}
									/>
								</label>
								{shell ? (
									<FeishuAuthSection
										t={t}
										draft={draft}
										onChangeDraft={onChangeDraft}
										shell={shell}
									/>
								) : null}
							</div>
						) : null}

						{draft.platform === 'qq' ? (
							<div className="ref-settings-bot-platform-stack">
								<div className="ref-settings-bot-grid">
									<label className="ref-settings-field">
										<span>{t('settings.bots.field.appId')}</span>
										<input
											type="text"
											value={draft.qq?.appId ?? ''}
											onChange={(event) =>
												onChangeDraft({
													...draft,
													qq: { ...(draft.qq ?? {}), appId: event.target.value },
												})
											}
											placeholder="102089000"
										/>
									</label>
									<label className="ref-settings-field">
										<span>{t('settings.bots.field.clientSecret')}</span>
										<input
											type="password"
											value={draft.qq?.clientSecret ?? ''}
											onChange={(event) =>
												onChangeDraft({
													...draft,
													qq: { ...(draft.qq ?? {}), clientSecret: event.target.value },
												})
											}
										/>
									</label>
								</div>
								<div className="ref-settings-bot-grid">
									<label className="ref-settings-field">
										<span>{t('settings.bots.qq.access.c2c.label')}</span>
										<VoidSelect
											value={draft.qq?.access?.c2c ?? 'open'}
											onChange={(next) =>
												onChangeDraft(patchQqAccess(draft, 'c2c', next as QqAccessMode))
											}
											options={qqAccessOptions(t)}
											ariaLabel={t('settings.bots.qq.access.c2c.label')}
										/>
										<p className="ref-settings-field-hint">
											{t('settings.bots.qq.access.c2c.hint')}
										</p>
									</label>
									<label className="ref-settings-field">
										<span>{t('settings.bots.qq.access.group.label')}</span>
										<VoidSelect
											value={draft.qq?.access?.group ?? 'open'}
											onChange={(next) =>
												onChangeDraft(patchQqAccess(draft, 'group', next as QqAccessMode))
											}
											options={qqAccessOptions(t)}
											ariaLabel={t('settings.bots.qq.access.group.label')}
										/>
										<p className="ref-settings-field-hint">
											{t('settings.bots.qq.access.group.hint')}
										</p>
									</label>
								</div>
								{/* info 角色权限（仅模式 A）：写入 bot_meta.ownerIds/adminIds */}
								<div className="ref-settings-bot-grid">
									<label className="ref-settings-field">
										<span>{t('settings.bots.field.ownerIds')}</span>
										<input
											type="text"
											value={commaTextFromList(draft.qq?.ownerIds)}
											onChange={(event) =>
												onChangeDraft({
													...draft,
													qq: {
														...(draft.qq ?? {}),
														ownerIds: commaListFromText(event.target.value),
													},
												})
											}
											placeholder={t('settings.bots.placeholder.ownerIds')}
										/>
									</label>
									<label className="ref-settings-field">
										<span>{t('settings.bots.field.adminIds')}</span>
										<input
											type="text"
											value={commaTextFromList(draft.qq?.adminIds)}
											onChange={(event) =>
												onChangeDraft({
													...draft,
													qq: {
														...(draft.qq ?? {}),
														adminIds: commaListFromText(event.target.value),
													},
												})
											}
											placeholder={t('settings.bots.placeholder.adminIds')}
										/>
									</label>
									<p className="ref-settings-field-hint">
										{t('settings.bots.hint.qqCommandRoles')}
									</p>
								</div>
							</div>
						) : null}

						{/* info OneBot 进阶配置改为嵌套抽屉，主编辑器仅保留入口 */}
						{draft.platform === 'qq' || draft.platform === 'onebot' ? (
							<div className="ref-settings-field">
								<span>{t('settings.bots.onebot.configTitle')}</span>
								<p className="ref-settings-field-hint">{t('settings.bots.onebot.configHint')}</p>
								<div className="ref-settings-bot-login-row">
									<button
										type="button"
										className="ref-settings-bot-modal-btn is-primary"
										onClick={() => setOnebotOpen(true)}
									>
										{t('settings.bots.onebot.advancedEntry')}
									</button>
								</div>
							</div>
						) : null}

						{draft.platform === 'wechat' ? (
							<div className="ref-settings-field ref-settings-bot-login">
								<span>{t('settings.bots.field.wechatLogin')}</span>
								<div className="ref-settings-bot-login-row">
									<span
										className={`ref-settings-bot-badge ${
											hasWechatToken
												? 'ref-settings-bot-badge--on'
												: 'ref-settings-bot-badge--off'
										}`}
									>
										{hasWechatToken
											? t('settings.bots.wechat.loggedIn')
											: t('settings.bots.wechat.notLoggedIn')}
									</span>
									{shell ? (
										<button
											type="button"
											className="ref-settings-bot-modal-btn is-primary"
											onClick={() => setWechatScanOpen(true)}
										>
											{t('settings.bots.wechat.scanButton')}
										</button>
									) : null}
									{hasWechatToken && shell ? (
										<button
											type="button"
											className="ref-settings-bot-modal-btn is-ghost"
											onClick={() => void onDisconnect(draft, onChangeDraft)}
										>
											{t('settings.bots.wechat.disconnect')}
										</button>
									) : null}
								</div>
								<p className="ref-settings-field-hint">{t('settings.bots.wechat.loginHint')}</p>
							</div>
						) : null}

						{/* info OneBot 桥接为本地反向 WS，无代理语义，隐藏通用代理行 */}
						{draft.platform !== 'onebot' ? (
							<label className="ref-settings-field">
								<span>{t('settings.bots.field.proxy')}</span>
								<input
									type="text"
									value={platformProxyValue(draft)}
									onChange={(event) => onChangeDraft(patchPlatformProxy(draft, event.target.value))}
									placeholder={t('settings.bots.placeholder.proxy')}
									autoComplete="off"
								/>
								<p className="ref-settings-field-hint">{t('settings.bots.hint.proxy')}</p>
							</label>
						) : null}
					</section>

					<section className="ref-settings-bot-section">
						<div className="ref-settings-bots-section-head">
							<div>
								<div className="ref-settings-bots-section-kicker">{t('settings.bots.section.persona.kicker')}</div>
								<h5 className="ref-settings-bots-section-title">{t('settings.bots.section.persona.title')}</h5>
							</div>
							<p className="ref-settings-bots-section-copy">{t('settings.bots.section.persona.copy')}</p>
						</div>
						<label className="ref-settings-field">
							<span>{t('settings.bots.field.systemPrompt')}</span>
							<textarea
								value={draft.systemPrompt ?? ''}
								onChange={(event) => patchDraft({ systemPrompt: event.target.value })}
								placeholder={t('settings.bots.placeholder.systemPrompt')}
							/>
						</label>
					</section>

					<section className="ref-settings-bot-section">
						<div className="ref-settings-bots-section-head">
							<div>
								<div className="ref-settings-bots-section-kicker">{t('settings.bots.section.skills.kicker')}</div>
								<h5 className="ref-settings-bots-section-title">{t('settings.bots.section.skills.title')}</h5>
							</div>
							<div>
								<p className="ref-settings-bots-section-copy">{t('settings.bots.section.skills.copy')}</p>
								<div className="ref-settings-bot-card-actions">
									<button
										type="button"
										className={`ref-settings-bot-chip-btn ${importingSkill ? 'is-active' : ''}`}
										onClick={() => void importSkillFolder()}
										disabled={!shell || importingSkill}
									>
										{importingSkill
											? t('settings.bots.action.importSkillLoading')
											: t('settings.bots.action.importSkillFolder')}
									</button>
								</div>
							</div>
						</div>
						<div className="ref-settings-bot-platform-stack">
							{(draft.skills ?? []).map((skill) => (
								<div key={skill.id} className="ref-settings-bot-preference-card">
									<div className="ref-settings-bot-preference-copy">
										<strong>{skill.name || t('settings.bots.empty.skills')}</strong>
										<p>{skill.description || skill.slug || '—'}</p>
									</div>
									<div className="ref-settings-bot-card-actions">
										<span
											className={`ref-settings-bot-chip-btn ${skill.enabled !== false ? 'is-active' : ''}`}
										>
											{skill.enabled !== false
												? t('settings.bots.action.skillEnabled')
												: t('settings.bots.action.skillDisabled')}
										</span>
										<button
											type="button"
											className="ref-settings-bot-chip-btn"
											onClick={() => openSkillEditor(skill)}
										>
											{t('common.edit')}
										</button>
										<button
											type="button"
											className="ref-settings-bot-chip-btn is-danger"
											onClick={() => removeSkill(skill.id)}
										>
											{t('settings.bots.action.removeSkill')}
										</button>
									</div>
								</div>
							))}
							<button type="button" className="ref-settings-bot-chip-btn" onClick={openNewSkillEditor}>
								{t('settings.bots.action.addSkill')}
							</button>
							{(draft.skills ?? []).length === 0 ? (
								<p className="ref-settings-field-hint">{t('settings.bots.empty.skills')}</p>
							) : null}
						</div>
					</section>
				</div>
			</SettingsOverlayDrawer>

			{/* info 技能子编辑：嵌套抽屉，保存后才写回机器人草稿 */}
			<SettingsOverlayDrawer
				open={skillEditor !== null}
				width={480}
				title={skillEditor?.skill.name || t('settings.bots.action.addSkill')}
				onClose={closeSkillEditor}
				footer={
					skillEditor ? (
						<div className="ref-settings-bot-modal-foot">
							{skillEditor.isNew ? (
								<span />
							) : (
								<button
									type="button"
									className="ref-settings-bot-chip-btn is-danger"
									onClick={() => removeSkill(skillEditor.skill.id)}
								>
									{t('settings.bots.action.removeSkill')}
								</button>
							)}
							<div className="ref-settings-bot-card-actions">
								<button
									type="button"
									className="ref-settings-bot-modal-btn is-ghost"
									onClick={closeSkillEditor}
								>
									{t('common.cancel')}
								</button>
								<button
									type="button"
									className="ref-settings-bot-modal-btn is-primary"
									onClick={saveSkillEditor}
								>
									{t('common.save')}
								</button>
							</div>
						</div>
					) : null
				}
			>
				{skillEditor ? (
					<div className="ref-settings-bot-platform-stack">
						<label className="ref-settings-field">
							<span>{t('settings.bots.field.skillName')}</span>
							<input
								type="text"
								value={skillEditor.skill.name}
								onChange={(event) => patchSkillDraft({ name: event.target.value })}
								placeholder={t('settings.bots.placeholder.skillName', { index: 1 })}
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.field.skillSlug')}</span>
							<input
								type="text"
								value={skillEditor.skill.slug}
								onChange={(event) =>
									patchSkillDraft({
										slug: event.target.value.replace(/^\.\//, '').trimStart(),
									})
								}
								placeholder={t('settings.bots.placeholder.skillSlug')}
							/>
							<p className="ref-settings-field-hint">{t('settings.bots.hint.skillSlug')}</p>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.field.skillDescription')}</span>
							<input
								type="text"
								value={skillEditor.skill.description}
								onChange={(event) => patchSkillDraft({ description: event.target.value })}
								placeholder={t('settings.bots.placeholder.skillDescription')}
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('settings.bots.field.skillContent')}</span>
							<textarea
								value={skillEditor.skill.content}
								onChange={(event) => patchSkillDraft({ content: event.target.value })}
								placeholder={t('settings.bots.placeholder.skillContent')}
								rows={6}
							/>
						</label>
						<div className="ref-settings-bot-card-actions">
							<button
								type="button"
								className={`ref-settings-bot-chip-btn ${
									skillEditor.skill.enabled !== false ? 'is-active' : ''
								}`}
								onClick={() => patchSkillDraft({ enabled: skillEditor.skill.enabled === false })}
							>
								{skillEditor.skill.enabled !== false
									? t('settings.bots.action.skillEnabled')
									: t('settings.bots.action.skillDisabled')}
							</button>
						</div>
					</div>
				) : null}
			</SettingsOverlayDrawer>

			{/* info OneBot 进阶配置：嵌套抽屉承载分组长表单；forceRender 保持风险入口常驻 */}
			{draft.platform === 'qq' || draft.platform === 'onebot' ? (
				<SettingsOverlayDrawer
					open={onebotOpen}
					forceRender
					width={560}
					title={t('settings.bots.onebot.configTitle')}
					onClose={() => setOnebotOpen(false)}
				>
					<OneBotConfigSection
						t={t}
						draft={draft}
						onChangeDraft={onChangeDraft}
						riskAcknowledged={riskAcknowledged}
						onRequestRiskAck={onRequestRiskAck}
					/>
				</SettingsOverlayDrawer>
			) : null}

			{wechatScanOpen && shell ? (
				<WechatScanModal
					t={t}
					draft={draft}
					shell={shell}
					onClose={() => setWechatScanOpen(false)}
					onScanned={(next) => {
						onChangeDraft(next);
						setWechatScanOpen(false);
					}}
				/>
			) : null}
		</>
	);
}

export function SettingsBotsPanel({ value, onChange, modelEntries, shell }: Props) {
	const { t } = useI18n();
	const [editorMode, setEditorMode] = useState<EditorMode | null>(null);
	const [draft, setDraft] = useState<BotIntegrationConfig | null>(null);
	const [connectionStateById, setConnectionStateById] = useState<Record<string, BotConnectionUiState>>({});
	// info 本次编辑会话的 OneBot 风险确认状态：每次打开编辑器重置，关闭即失效
	const [editorRiskAcknowledged, setEditorRiskAcknowledged] = useState(false);
	// info 可绑定 Agent 清单（面板打开时拉一次；失败退化为空，下拉仅剩「不绑定」）
	const [agentOptions, setAgentOptions] = useState<BotAgentOption[]>([]);
	// info 渠道日志弹窗目标（id + platform 组成 ChannelsLogs 查询键；null 即关闭）
	const [logTarget, setLogTarget] = useState<{ id: string; platform: BotPlatform } | null>(null);
	// info 风险确认弹框开关
	const [riskModalOpen, setRiskModalOpen] = useState(false);

	useEffect(() => {
		if (!shell) {
			return;
		}
		let cancelled = false;
		void (async () => {
			try {
				const r = (await shell.invoke('settings:listBotAgents', {})) as {
					ok?: boolean;
					agents?: BotAgentOption[];
				};
				if (!cancelled && r?.ok && Array.isArray(r.agents)) {
					setAgentOptions(r.agents);
				}
			} catch {
				/* 拉取失败静默保持空清单，不阻断面板其他功能 */
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [shell]);
	// info 运行状态数据源（Channels 运行时；面板打开与同步完成后各拉一次）
	const { statuses: runtimeStatuses, refresh: refreshRuntimeStatus } = useBotChannelStatus(
		shell ?? undefined,
		useMemo(
			() => value.map((item) => ({ id: item.id, platform: item.platform })),
			[value],
		),
	);

	// info 保存/开关/删除触发 sync 完成后广播事件；监听该事件即时刷新运行状态（无固定延迟）
	useEffect(() => {
		const handler = () => refreshRuntimeStatus();
		window.addEventListener('bots-channels-synced', handler);
		return () => window.removeEventListener('bots-channels-synced', handler);
	}, [refreshRuntimeStatus]);

	const activeCount = value.filter((item) => item.enabled !== false).length;
	const restrictedCount = value.filter((item) => countAllowedChats(item) > 0).length;
	const whitelistedUsers = value.reduce((sum, item) => sum + countAllowedUsers(item), 0);

	const openCreate = (platform: BotPlatform) => {
		// info 每次打开编辑器都重置风险门槛，强制本次编辑重新确认
		setEditorRiskAcknowledged(false);
		setRiskModalOpen(false);
		setEditorMode('create');
		setDraft(createBotForPlatform(platform, t));
	};

	const openEdit = (item: BotIntegrationConfig) => {
		// info 每次打开编辑器都重置风险门槛，强制本次编辑重新确认
		setEditorRiskAcknowledged(false);
		setRiskModalOpen(false);
		setEditorMode('edit');
		setDraft(cloneIntegration(item));
	};

	const closeEditor = () => {
		setEditorMode(null);
		setDraft(null);
		setEditorRiskAcknowledged(false);
		setRiskModalOpen(false);
	};

	// info 打开渠道日志弹窗（channelType=平台、accountId=集成 id，与 ChannelsLogs 后端键一致）
	const openChannelLog = useCallback((item: BotIntegrationConfig) => {
		setLogTarget({ id: item.id, platform: item.platform });
	}, []);

	// info 关闭渠道日志弹窗
	const closeChannelLog = useCallback(() => {
		setLogTarget(null);
	}, []);

	// info 唤起 OneBot 风险确认弹框（编辑器进阶入口触发）
	const openRiskGate = useCallback(() => {
		setRiskModalOpen(true);
	}, []);

	// info 风险确认成功：仅本次编辑会话放行，关闭编辑器后失效
	const handleRiskOk = useCallback(() => {
		setRiskModalOpen(false);
		setEditorRiskAcknowledged(true);
	}, []);

	// info 取消/关闭风险确认弹框
	const closeRiskGate = useCallback(() => {
		setRiskModalOpen(false);
	}, []);

	const saveEditor = () => {
		if (!draft || !editorMode) {
			return;
		}
		const next = cloneIntegration(draft);
		// 提交草稿并关闭编辑器
		const commit = () => {
			if (editorMode === 'create') {
				onChange([...value, next]);
			} else {
				onChange(value.map((item) => (item.id === next.id ? next : item)));
			}
			closeEditor();
		};
		// info 审批转发开启但无角色时保存前提示，避免转发后无人可处理
		if (next.platform === 'onebot' && next.onebot?.approvalRelayEnabled === true) {
			const roleCheck = checkApprovalRelayRoles({
				enabled: true,
				ownerIds: next.onebot.ownerIds,
				adminIds: next.onebot.adminIds,
			});
			if (!roleCheck.ok) {
				settingsOverlayConfirm({
					title: t('settings.bots.onebot.group.approval'),
					content: t('settings.bots.onebot.field.approvalRolesRequired'),
					okText: t('common.save'),
					cancelText: t('common.cancel'),
					onOk: commit,
				});
				return;
			}
		}
		// info 微信账号级互斥提示：同一微信号在两端同时登录会互相挤下线，保存前明确告知
		if (next.platform === 'wechat' && next.enabled !== false && shell) {
			settingsOverlayConfirm({
				title: t('settings.bots.field.wechatLogin'),
				content: t('settings.bots.wechat.mutexConfirm'),
				okText: t('common.save'),
				cancelText: t('common.cancel'),
				onOk: commit,
			});
			return;
		}
		commit();
	};

	const toggleEnabled = (id: string) => {
		onChange(value.map((item) => (item.id === id ? { ...item, enabled: item.enabled === false } : item)));
	};

	const removeOne = (id: string) => {
		onChange(value.filter((item) => item.id !== id));
		if (draft?.id === id) {
			closeEditor();
		}
		// info 日志弹窗正指向被删 bot 时一并关闭，避免悬挂在已删除渠道上
		setLogTarget((prev) => (prev?.id === id ? null : prev));
		setConnectionStateById((prev) => {
			const next = { ...prev };
			delete next[id];
			return next;
		});
	};

	/** 删除渠道前二次确认，避免误删已保存的机器人配置 */
	const requestRemoveOne = (item: BotIntegrationConfig) => {
		settingsOverlayConfirm({
			title: t('settings.bots.action.remove'),
			content: item.name || item.id,
			danger: true,
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			onOk: () => removeOne(item.id),
		});
	};

	const runConnectionTest = async (item: BotIntegrationConfig) => {
		if (!shell) {
			setConnectionStateById((prev) => ({
				...prev,
				[item.id]: { status: 'done', ok: false, message: t('settings.bots.test.unavailable') },
			}));
			return;
		}
		setConnectionStateById((prev) => ({ ...prev, [item.id]: { status: 'loading' } }));
		try {
			const result = (await shell.invoke('settings:testBotConnection', item)) as { ok?: boolean; message?: string };
			setConnectionStateById((prev) => ({
				...prev,
				[item.id]: {
					status: 'done',
					ok: result.ok === true,
					message:
						typeof result.message === 'string' && result.message.trim()
							? result.message.trim()
							: result.ok
								? t('settings.bots.test.success')
								: t('settings.bots.test.failure'),
				},
			}));
		} catch (error) {
			setConnectionStateById((prev) => ({
				...prev,
				[item.id]: {
					status: 'done',
					ok: false,
					message: error instanceof Error ? error.message : String(error ?? t('settings.bots.test.failure')),
				},
			}));
		}
	};

	return (
		<>
			<div className="ref-settings-panel ref-settings-panel--bots">
				<div className="ref-settings-bots-shell">
					<section className="ref-settings-bots-hero">
						<div>
							<div className="ref-settings-bots-kicker">{t('settings.bots.hero.kicker')}</div>
							<h3 className="ref-settings-bots-title">{t('settings.bots.hero.title')}</h3>
							<p className="ref-settings-bots-subtitle">{t('settings.bots.hero.subtitle')}</p>
						</div>
						<div className="ref-settings-bots-stats">
							<div className="ref-settings-bots-stat">
								<span className="ref-settings-bots-stat-label">{t('settings.bots.stats.configured')}</span>
								<strong>{value.length}</strong>
							</div>
							<div className="ref-settings-bots-stat">
								<span className="ref-settings-bots-stat-label">{t('settings.bots.stats.enabled')}</span>
								<strong>{activeCount}</strong>
							</div>
							<div className="ref-settings-bots-stat">
								<span className="ref-settings-bots-stat-label">{t('settings.bots.stats.groups')}</span>
								<strong>{restrictedCount}</strong>
							</div>
							<div className="ref-settings-bots-stat">
								<span className="ref-settings-bots-stat-label">{t('settings.bots.stats.users')}</span>
								<strong>{whitelistedUsers}</strong>
							</div>
						</div>
					</section>

					<section className="ref-settings-bots-add-section">
						<div className="ref-settings-bots-section-head">
							<div>
								<div className="ref-settings-bots-section-kicker">{t('settings.bots.quickStart.kicker')}</div>
								<h4 className="ref-settings-bots-section-title">{t('settings.bots.quickStart.title')}</h4>
							</div>
							<p className="ref-settings-bots-section-copy">{t('settings.bots.quickStart.copy')}</p>
						</div>
						<div className="ref-settings-bots-platform-grid">
							{CREATE_PLATFORM_KEYS.map((platform) => {
								const meta = PLATFORM_META[platform];
								return (
									<button
										key={platform}
										type="button"
										className="ref-settings-bots-platform-card"
										style={{ '--bot-accent': meta.accent } as CSSProperties}
										onClick={() => openCreate(platform)}
									>
										<div className="ref-settings-bots-platform-icon">{platformIcon(platform)}</div>
										<div className="ref-settings-bots-platform-head">
											<strong>{platformLabel(platform, t)}</strong>
											<span>{platformAddHint(platform, t)}</span>
										</div>
									</button>
								);
							})}
						</div>
					</section>

					{value.length === 0 ? (
						<section className="ref-settings-bots-empty">
							<div
								className="ref-settings-bots-empty-ico"
								style={{ '--bot-accent': PLATFORM_META.telegram.accent } as CSSProperties}
							>
								{platformIcon('telegram')}
							</div>
							<div>
								<h4>{t('settings.bots.empty.title')}</h4>
								<p>{t('settings.bots.empty.body')}</p>
							</div>
						</section>
					) : null}

					<div className="ref-settings-bots-list">
						{value.map((item, index) => {
							const current = ensurePlatformShape(item, item.platform);
							const meta = PLATFORM_META[current.platform];
							const summary = botCardSummary(current, t);
							const modelText = modelLabel(current.defaultModelId, modelEntries, t);
							const enabled = current.enabled !== false;
							const connectionState = connectionStateById[current.id];
							return (
								<article
									key={current.id}
									className={`ref-settings-bot-card ${enabled ? 'is-enabled' : 'is-disabled'}`}
									style={{ '--bot-accent': meta.accent } as CSSProperties}
								>
									<div className="ref-settings-bot-card-head">
										<div className="ref-settings-bot-card-main">
											<div className="ref-settings-bot-card-mark">{platformIcon(current.platform)}</div>
											<div className="ref-settings-bot-card-copy">
												<div className="ref-settings-bot-card-kicker">
													{t('settings.bots.card.number', { count: index + 1 })} · {platformLabel(current.platform, t)}
												</div>
												<h4 className="ref-settings-bot-card-title">
													{current.name.trim() || `${platformLabel(current.platform, t)} ${t('settings.nav.bots')}`}
												</h4>
												<p className="ref-settings-bot-card-subtitle">
													{platformDescription(current.platform, t)}
												</p>
											</div>
										</div>
										<div className="ref-settings-bot-card-controls">
											<button
												type="button"
												role="switch"
												aria-checked={enabled}
												className={`ref-settings-bot-switch ${enabled ? 'is-on' : 'is-off'}`}
												onClick={() => toggleEnabled(current.id)}
											>
												<span className="ref-settings-bot-switch-track" aria-hidden>
													<span className="ref-settings-bot-switch-thumb" />
												</span>
												<span className="ref-settings-bot-switch-copy">
													<strong>{enabled ? t('settings.bots.switch.on') : t('settings.bots.switch.off')}</strong>
													<small>{t('settings.bots.switch.hint')}</small>
												</span>
											</button>
											<div className="ref-settings-bot-card-actions">
												<button
													type="button"
													className={`ref-settings-bot-chip-btn ${connectionState?.status === 'loading' ? 'is-active' : ''}`}
													onClick={() => void runConnectionTest(current)}
													disabled={connectionState?.status === 'loading' || !shell}
												>
													{connectionState?.status === 'loading' ? t('settings.bots.action.testing') : t('settings.bots.action.test')}
												</button>
											<button
												type="button"
												className="ref-settings-bot-chip-btn"
												onClick={() => openEdit(current)}
											>
												{t('settings.bots.action.edit')}
											</button>
											<button
												type="button"
												className="ref-settings-bot-chip-btn"
												onClick={() => openChannelLog(current)}
											>
												{t('bots.log.open')}
											</button>
											<button
												type="button"
												className="ref-settings-bot-chip-btn is-danger"
												onClick={() => requestRemoveOne(current)}
											>
												{t('settings.bots.action.remove')}
											</button>
											</div>
										</div>
									</div>

									<div className="ref-settings-bot-badges">
										<span className="ref-settings-bot-badge">{modelText}</span>
										<span className="ref-settings-bot-badge">{summary.chats}</span>
										<span className="ref-settings-bot-badge">{summary.users}</span>
										<span className="ref-settings-bot-badge">{summary.skills}</span>
										{(() => {
											// info 运行状态徽标（Channels 运行时真实状态；unknown 为拉取失败灰态兜底）
											const runtime = runtimeStatuses[current.id];
											const state = runtime?.state ?? 'unknown';
											const suffix = runtimeStateKeySuffix(state);
											return (
												<span
													className={`ref-settings-bot-badge ref-settings-bot-runtime is-${suffix}`}
													title={runtime?.errorSummary ?? ''}
												>
													<span className="ref-settings-bot-runtime-dot" aria-hidden />
													{t(`settings.bots.runtime.${suffix}`)}
												</span>
											);
										})()}
									</div>

									{connectionState ? (
										<div
											className={`ref-settings-bot-connection ${
												connectionState.status === 'loading'
													? 'is-loading'
													: connectionState.ok
														? 'is-success'
														: 'is-error'
											}`}
										>
											<span className="ref-settings-bot-connection-dot" aria-hidden />
											<div className="ref-settings-bot-connection-copy">
												<strong>
													{connectionState.status === 'loading'
														? t('settings.bots.test.running')
														: connectionState.ok
															? t('settings.bots.test.success')
															: t('settings.bots.test.failure')}
												</strong>
												<span>
													{connectionState.status === 'loading'
														? t('settings.bots.test.runningHint')
														: connectionState.message}
												</span>
											</div>
										</div>
									) : null}

									<div className="ref-settings-bot-overview">
										<div className="ref-settings-bot-overview-item">
											<span>{t('settings.bots.overview.groups')}</span>
											<strong>{summary.chats}</strong>
										</div>
										<div className="ref-settings-bot-overview-item">
											<span>{t('settings.bots.overview.users')}</span>
											<strong>{summary.users}</strong>
										</div>
										<div className="ref-settings-bot-overview-item">
											<span>{t('settings.bots.overview.prompt')}</span>
											<strong>{summary.prompt}</strong>
										</div>
										<div className="ref-settings-bot-overview-item">
											<span>{t('settings.bots.overview.skills')}</span>
											<strong>{summary.skills}</strong>
										</div>
									</div>
								</article>
							);
						})}
					</div>
				</div>
			</div>

			{draft && editorMode ? (
				<BotEditorModal
					t={t}
					mode={editorMode}
					draft={draft}
					modelEntries={modelEntries}
					agentOptions={agentOptions}
					shell={shell}
					riskAcknowledged={editorRiskAcknowledged}
					onRequestRiskAck={openRiskGate}
					onChangeDraft={setDraft}
					onClose={closeEditor}
					onSave={saveEditor}
				/>
			) : null}

			{/* info OneBot 风险确认弹框：确认成功后仅本次编辑会话放行（fail-closed，失败保持未确认） */}
			<OneBotRiskGateModal
				open={riskModalOpen}
				t={t}
				onOk={handleRiskOk}
				onCancel={closeRiskGate}
			/>

			{logTarget && shell ? (
				<BotChannelLogDialog
					open
					channelType={logTarget.platform}
					accountId={logTarget.id}
					t={t}
					onClose={closeChannelLog}
				/>
			) : null}
		</>
	);
}
