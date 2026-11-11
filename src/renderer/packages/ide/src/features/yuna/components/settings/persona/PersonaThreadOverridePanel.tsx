/**
 * 线程级人设覆盖：为指定会话选择独立人设。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PersonaRegistry } from '../../../../../../../../../shared/ide/personaSettings';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';

interface ThreadSummary {
	id: string;
	title?: string;
	updatedAt?: number;
}

interface Props {
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 注册表 */
	registry: PersonaRegistry | null;
	/** 当前选中人设 */
	personaId: string;
	/** 变更后刷新 */
	onChanged: () => void;
}

/**
 * 线程覆盖面板
 */
export function PersonaThreadOverridePanel({ shell, registry, personaId, onChanged }: Props) {
	const { t } = useI18n();
	const [threads, setThreads] = useState<ThreadSummary[]>([]);
	const [threadId, setThreadId] = useState('');
	const [loading, setLoading] = useState(false);
	const [busy, setBusy] = useState(false);

	/** 读取近期线程 */
	const loadThreads = useCallback(async () => {
		if (!shell) {
			return;
		}
		setLoading(true);
		try {
			const result = (await shell.invoke('threads:listLight')) as
				| { ok?: boolean; threads?: ThreadSummary[]; currentId?: string | null }
				| undefined;
			const list = (result?.threads ?? [])
				.filter((item): item is ThreadSummary => typeof item?.id === 'string')
				.sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0));
			// info 当前会话不在近期列表中时补一项，保证可直接为当前会话设置覆盖
			const currentId = result?.currentId ?? '';
			if (currentId && !list.some((item) => item.id === currentId)) {
				list.unshift({ id: currentId, title: t('persona.threadCurrent') });
			}
			setThreads(list);
			if (!threadId && list[0]) {
				setThreadId(list[0].id);
			}
		} catch {
			setThreads([]);
		} finally {
			setLoading(false);
		}
	}, [shell, threadId, t]);

	useEffect(() => {
		void loadThreads();
	}, [loadThreads]);

	/** 应用覆盖 */
	const handleApply = useCallback(async () => {
		if (!shell || busy || !threadId || !personaId) {
			return;
		}
		setBusy(true);
		try {
			await shell.invoke('settings:agentPersonaSetEnabled', {
				id: personaId,
				enabled: true,
			});
			await shell.invoke('settings:agentPersonaSetThreadOverride', {
				threadId,
				id: personaId,
			});
			onChanged();
		} finally {
			setBusy(false);
		}
	}, [shell, busy, threadId, personaId, onChanged]);

	/** 清除覆盖 */
	const handleClear = useCallback(async () => {
		if (!shell || busy || !threadId) {
			return;
		}
		setBusy(true);
		try {
			await shell.invoke('settings:agentPersonaClearThreadOverride', { threadId });
			onChanged();
		} finally {
			setBusy(false);
		}
	}, [shell, busy, threadId, onChanged]);

	/** 会话下拉选项 */
	const threadOptions = useMemo(
		() =>
			threads.map((thread) => ({
				value: thread.id,
				label: thread.title?.trim() || thread.id,
			})),
		[threads],
	);

	/** 覆盖条目 */
	const overrides = useMemo(() => {
		const map = registry?.threadOverrides ?? {};
		return Object.entries(map).map(([key, id]) => {
			const persona = registry?.personas.find((item) => item.id === id);
			const thread = threads.find((item) => item.id === key);
			return {
				threadId: key,
				threadTitle: thread?.title?.trim() || key,
				personaName: persona?.name ?? id,
			};
		});
	}, [registry, threads]);

	return (
		<div className="ref-settings-agent-card">
			<div className="ref-settings-agent-card-title">{t('persona.threadOverrideTitle')}</div>
			<p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
				{t('persona.threadOverrideDesc')}
			</p>
			{loading ? (
				<p className="ref-settings-agent-card-desc">{t('persona.loading')}</p>
			) : (
				<>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('persona.threadLabel')}</span>
						<VoidSelect
							value={threadId}
							onChange={setThreadId}
							ariaLabel={t('persona.threadLabel')}
							options={threadOptions}
						/>
					</label>
					<div className="ref-persona-toolbar">
						<button
							type="button"
							className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
							disabled={busy || !threadId || !personaId}
							onClick={() => void handleApply()}
						>
							{busy ? t('persona.loading') : t('persona.threadApply')}
						</button>
						<button
							type="button"
							className="ref-settings-agent-new-btn"
							disabled={busy || !threadId}
							onClick={() => void handleClear()}
						>
							{t('persona.threadClear')}
						</button>
					</div>
					{overrides.length > 0 ? (
						<div className="ref-persona-row-meta">
							{overrides.map((item) => (
								<span className="ref-persona-badge" key={item.threadId}>
									{item.threadTitle} · {item.personaName}
								</span>
							))}
						</div>
					) : null}
				</>
			)}
		</div>
	);
}
