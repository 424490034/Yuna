/**
 * 全局人设切换器：跨全部 Tab 选择当前生效人设。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import { useAgentPersonas } from '../../../hooks/useAgentPersonas';
import { VoidSelect } from '../../common/VoidSelect';

interface Props {
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 外部刷新令牌 */
	refreshToken?: number;
	/** 切换后通知上层刷新 */
	onChanged?: () => void;
}

/** 库标识 → 文案 */
const LIBRARY_LABELS: Record<string, string> = {
	'agent-persona': '人设作用域',
	'persona-manager': '人格管理',
};

/**
 * 全局人设切换器
 */
export function GlobalPersonaSwitcher({ shell, refreshToken, onChanged }: Props) {
	const { t } = useI18n();
	const personas = useAgentPersonas(shell);
	const [busy, setBusy] = useState(false);
	const refresh = personas.refresh;

	useEffect(() => {
		if (refreshToken && refreshToken > 0) {
			void refresh();
		}
	}, [refreshToken, refresh]);

	/** 可选人设 */
	const options = useMemo(
		() =>
			(personas.registry?.personas ?? [])
				.filter((item) => item.libraryId !== 'tavern' && item.source !== 'card')
				.map((item) => ({
					id: item.id,
					label: item.libraryId
						? `${LIBRARY_LABELS[item.libraryId] ?? item.libraryId} · ${item.name}`
						: item.name,
					enabled: item.enabled,
				})),
		[personas.registry],
	);

	/** 切换全局人设 */
	const handleChange = useCallback(
		async (id: string) => {
			if (!id || busy) {
				return;
			}
			setBusy(true);
			try {
				const target = personas.registry?.personas.find((item) => item.id === id);
				if (target && !target.enabled) {
					await personas.setEnabled(id, true);
				}
				if (personas.effectivePersonaId !== id) {
					await personas.setActive(id);
				}
				onChanged?.();
			} finally {
				setBusy(false);
			}
		},
		[busy, personas, onChanged],
	);

	const sourceLabel =
		personas.matchedBy === 'thread'
			? t('persona.matchedBy.thread')
			: personas.matchedBy === 'workspace'
				? t('persona.matchedBy.workspace')
				: t('persona.matchedBy.global');

	return (
		<div className="ref-persona-global-switcher">
			<div className="ref-persona-global-switcher-label">
				{t('persona.globalSwitchLabel')}
				<span className="ref-persona-badge">{sourceLabel}</span>
			</div>
			<VoidSelect
				className="ref-persona-global-switcher-select"
				value={personas.effectivePersonaId}
				disabled={busy || options.length === 0}
				onChange={(next) => void handleChange(next)}
				ariaLabel={t('persona.globalSwitchLabel')}
				variant="compact"
				options={options.map((option) => ({
					value: option.id,
					label: option.enabled ? option.label : `${option.label}（未启用）`,
				}))}
			/>
		</div>
	);
}
