// info Dock 适配器引导：列出不可用适配器与安装提示，并引导到「设置 → 调试适配器」

import { useMemo } from 'react';
import type { DapAdapterItem } from '../../../../../../agent-chat/src/apis/dap';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { EmptyHint, List, MutedText, SectionHeader, SectionTitle, StaticRow } from './debugDock.styles';

/** 适配器引导 props */
export interface DebugAdapterGuideProps {
	/** 适配器清单 */
	adapters: DapAdapterItem[];
	/** 是否加载中 */
	loading: boolean;
}

/** 适配器引导 */
export function DebugAdapterGuide({ adapters, loading }: DebugAdapterGuideProps) {
	const { t } = useI18n();
	// info 仅展示不可用适配器（可用项无需引导）
	const unavailable = useMemo(() => adapters.filter((adapter) => !adapter.available), [adapters]);
	if (!loading && unavailable.length === 0) return null;
	return (
		<>
			<SectionHeader>
				<SectionTitle>{t('agent.debug.adapters')}</SectionTitle>
				{loading ? <MutedText>{t('agent.debug.loading')}</MutedText> : null}
			</SectionHeader>
			{loading ? (
				<EmptyHint>{t('agent.debug.loading')}</EmptyHint>
			) : (
				<List>
					{unavailable.map((adapter) => (
						<StaticRow key={adapter.id} title={adapter.installHint}>
							<MutedText>{adapter.id}</MutedText>
							<MutedText>{adapter.installHint}</MutedText>
						</StaticRow>
					))}
				</List>
			)}
			<EmptyHint>{t('agent.debug.adapters.settingsHint')}</EmptyHint>
		</>
	);
}
