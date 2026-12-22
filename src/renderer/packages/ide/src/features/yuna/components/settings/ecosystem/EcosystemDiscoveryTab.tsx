/**
 * 生态页·发现清单 Tab：技能/命令/代理/插件来源、覆盖记录与扫描错误。
 */

import { useMemo } from 'react';
import { useI18n } from '../../../i18n';
import type {
	EcosystemDiscoverySnapshot,
	EcosystemItem,
	EcosystemItemKind,
	EcosystemSource,
} from '../../../types/ecosystemTypes';
import {
	ActionButton,
	Badge,
	BadgeRow,
	Card,
	CardDesc,
	CardList,
	CardMain,
	CardTitle,
	Empty,
	ErrorText,
	Muted,
	PathText,
	Section,
	SectionHead,
	SectionTitle,
	StatBadge,
	StatRow,
} from './ecosystemPanel.styles';

/** 组件入参 */
export interface EcosystemDiscoveryTabProps {
	/** 发现快照 */
	snapshot: EcosystemDiscoverySnapshot | undefined;
	/** 是否请求中 */
	loading: boolean;
	/** 刷新回调 */
	onRefresh: () => void;
}

/** 条目类型展示顺序 */
const KIND_ORDER: EcosystemItemKind[] = ['skill', 'command', 'agent', 'plugin'];

/** 来源徽标色调 */
function sourceTone(source: EcosystemSource): 'project' | 'user' | 'plugin' | 'builtin' {
	if (source === 'project') return 'project';
	if (source === 'user') return 'user';
	if (source === 'plugin') return 'plugin';
	return 'builtin';
}

/** 判断描述是否可展示（过滤仅分隔符的脏数据，如单个竖线） */
function isDescUsable(desc: string | undefined): boolean {
	if (!desc) return false;
	const trimmed = desc.trim();
	return trimmed.length > 0 && !/^[|·—-]+$/.test(trimmed);
}

/**
 * 发现清单 Tab
 */
export function EcosystemDiscoveryTab(props: EcosystemDiscoveryTabProps) {
	const { snapshot, loading, onRefresh } = props;
	const { t } = useI18n();
	const grouped = useMemo(() => {
		const map = new Map<EcosystemItemKind, EcosystemItem[]>();
		for (const item of snapshot?.items ?? []) {
			const bucket = map.get(item.kind) ?? [];
			bucket.push(item);
			map.set(item.kind, bucket);
		}
		return KIND_ORDER.map((kind) => ({ kind, items: map.get(kind) ?? [] })).filter((group) => group.items.length > 0);
	}, [snapshot]);

	return (
		<Section>
			<SectionHead>
				<SectionTitle>{t('ecosystem.discovery.title')}</SectionTitle>
				<ActionButton type="button" onClick={onRefresh} disabled={loading}>
					{loading ? t('ecosystem.common.loading') : t('ecosystem.common.refresh')}
				</ActionButton>
			</SectionHead>
			<Muted>
				{snapshot?.workspaceRoot
					? t('ecosystem.discovery.workspace', { root: snapshot.workspaceRoot })
					: t('ecosystem.discovery.noWorkspace')}
			</Muted>
			{snapshot ? (
				<StatRow>
					<StatBadge>{t('ecosystem.discovery.total', { count: snapshot.summary.total })}</StatBadge>
					{KIND_ORDER.filter((kind) => snapshot.summary.byKind[kind]).map((kind) => (
						<StatBadge key={kind}>
							{t(`ecosystem.kind.${kind}`)} {snapshot.summary.byKind[kind]}
						</StatBadge>
					))}
				</StatRow>
			) : null}
			{snapshot?.errors.length ? (
				<ErrorText>{snapshot.errors.join('；')}</ErrorText>
			) : null}
			{grouped.length === 0 ? (
				<Empty>{t('ecosystem.discovery.empty')}</Empty>
			) : (
				grouped.map((group) => (
					<div key={group.kind}>
						<SectionTitle>{t(`ecosystem.kind.${group.kind}`)}</SectionTitle>
						<CardList>
							{group.items.map((item) => (
								<Card key={`${item.kind}:${item.name}:${item.path}`}>
									<CardMain>
										<CardTitle>{item.name}</CardTitle>
										{isDescUsable(item.description) ? <CardDesc>{item.description}</CardDesc> : null}
										<PathText>{item.path}</PathText>
									</CardMain>
									<BadgeRow>
										<Badge $tone={sourceTone(item.source)}>{t(`ecosystem.source.${item.source}`)}</Badge>
										{item.version ? <Badge $tone="muted">{item.version}</Badge> : null}
									</BadgeRow>
								</Card>
							))}
						</CardList>
					</div>
				))
			)}
			{snapshot?.duplicates.length ? (
				<div>
					<SectionTitle>{t('ecosystem.discovery.duplicates', { count: snapshot.duplicates.length })}</SectionTitle>
					<CardList>
						{snapshot.duplicates.map((duplicate) => (
							<Card key={`${duplicate.kind}:${duplicate.name}`}>
								<CardMain>
									<CardTitle>
										{t(`ecosystem.kind.${duplicate.kind}`)} · {duplicate.name}
									</CardTitle>
									<PathText>
										{t('ecosystem.discovery.kept', { source: duplicate.kept.source, path: duplicate.kept.path })}
									</PathText>
									{duplicate.dropped.map((dropped) => (
										<PathText key={`${dropped.source}:${dropped.path}:${dropped.name}`}>
											{t('ecosystem.discovery.dropped', { source: dropped.source, path: dropped.path })}
										</PathText>
									))}
								</CardMain>
							</Card>
						))}
					</CardList>
				</div>
			) : null}
		</Section>
	);
}
