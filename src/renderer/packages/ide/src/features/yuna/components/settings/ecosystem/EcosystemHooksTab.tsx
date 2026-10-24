/**
 * 生态页·钩子 Tab：工作区钩子配置、审批状态与开关。
 */

import { useI18n } from '../../../i18n';
import type { EcosystemHooksStatus } from '../../../types/ecosystemTypes';
import {
	ActionButton,
	Badge,
	BadgeRow,
	Card,
	CardList,
	CardMain,
	CardTitle,
	DangerButton,
	Empty,
	ErrorText,
	Muted,
	PathText,
	Section,
	SectionHead,
	SectionTitle,
	SwitchHint,
	SwitchRow,
	SwitchText,
	SwitchTitle,
} from './ecosystemPanel.styles';

/** 组件入参 */
export interface EcosystemHooksTabProps {
	/** 钩子状态 */
	status: EcosystemHooksStatus | undefined;
	/** 是否请求中 */
	loading: boolean;
	/** 是否启用钩子 */
	enabled: boolean;
	/** 切换启用状态 */
	onToggleEnabled: (next: boolean) => void;
	/** 刷新状态 */
	onRefresh: () => void;
	/** 清除当前工作区审批 */
	onClearApproval: () => void;
}

/**
 * 钩子 Tab
 */
export function EcosystemHooksTab(props: EcosystemHooksTabProps) {
	const { status, loading, enabled, onToggleEnabled, onRefresh, onClearApproval } = props;
	const { t } = useI18n();
	const hooks = status?.hooks ?? [];

	return (
		<Section>
			<SectionHead>
				<SectionTitle>{t('ecosystem.hooks.title')}</SectionTitle>
				<ActionButton type="button" onClick={onRefresh} disabled={loading}>
					{loading ? t('ecosystem.common.loading') : t('ecosystem.common.refresh')}
				</ActionButton>
			</SectionHead>
			<SwitchRow>
				<input
					type="checkbox"
					checked={enabled}
					onChange={(event) => onToggleEnabled(event.target.checked)}
				/>
				<SwitchText>
					<SwitchTitle>{t('ecosystem.hooks.enable')}</SwitchTitle>
					<SwitchHint>{t('ecosystem.hooks.enableHint')}</SwitchHint>
				</SwitchText>
			</SwitchRow>
			<Muted>{t('ecosystem.hooks.configPath')}</Muted>
			<PathText>{status?.configPath ?? t('ecosystem.hooks.noWorkspace')}</PathText>
			<BadgeRow>
				<Badge $tone="muted">
					{status?.exists ? t('ecosystem.hooks.exists') : t('ecosystem.hooks.missing')}
				</Badge>
				<Badge $tone={status?.approved ? 'project' : 'muted'}>
					{status?.approved ? t('ecosystem.hooks.approved') : t('ecosystem.hooks.pending')}
				</Badge>
				<Badge $tone="muted">{t('ecosystem.hooks.count', { count: hooks.length })}</Badge>
			</BadgeRow>
			{status?.errors.length ? <ErrorText>{status.errors.join('；')}</ErrorText> : null}
			{hooks.length === 0 ? (
				<Empty>{t('ecosystem.hooks.empty')}</Empty>
			) : (
				<CardList>
					{hooks.map((hook) => (
						<Card key={`${hook.kind}:${hook.name}`}>
							<CardMain>
								<CardTitle>{hook.name}</CardTitle>
								<BadgeRow>
									<Badge $tone="muted">{t(`ecosystem.hookKind.${hook.kind}`)}</Badge>
									<Badge $tone="muted">{hook.matcher}</Badge>
									<Badge $tone="muted">{t('ecosystem.hooks.timeout', { ms: hook.timeoutMs })}</Badge>
									{!hook.enabled ? <Badge $tone="muted">{t('ecosystem.hooks.disabled')}</Badge> : null}
								</BadgeRow>
								<PathText>{hook.command}</PathText>
							</CardMain>
						</Card>
					))}
				</CardList>
			)}
			<DangerButton type="button" onClick={onClearApproval} disabled={!status?.approved || loading}>
				{t('ecosystem.hooks.clearApproval')}
			</DangerButton>
		</Section>
	);
}
