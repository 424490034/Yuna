/**
 * 设置页：五个分组，每组独立保存条（仅改动/保存中/失败时可见）
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { HarnessSection } from '../components/HarnessSection';
import { SaveBar } from '../components/SaveBar';
import { SettingsFieldEditor } from '../components/SettingsFieldEditor';
import { useSuperAgentPoll } from '../hooks/useSuperAgentPoll';
import { useSuperAgentAction } from '../hooks/useSuperAgentAction';
import type { SettingsGroupDto } from '../../../../../../../shared/ide/superagent/dto';
import type { SettingsGroup } from '../../../../../../../shared/ide/superagent/constants';

/** 分组中文标题 */
const GROUP_LABEL: Record<SettingsGroup, string> = {
	source: '来源',
	eval: '评估',
	execution: '执行',
	prompts: '提示词',
	deployment: '部署',
};

/** 分组职责说明 */
const GROUP_DESC: Record<SettingsGroup, string> = {
	source: '每源配置与启用状态，与来源页同构。',
	eval: '策略版本、规则列表与各来源的允许名单 / 准入表 / 机器人名单。',
	execution: 'worker 模型、并发上限、目录根、prepare 命令、禁用命令。',
	prompts: '团队段落、内置段覆盖、技能与版本历史。',
	deployment: 'stateDir、机器上限、setup 状态。首期严格单实例，多主机字段只读。',
};

/** 单分组卡片 Props */
interface SettingsGroupCardProps {
	/** 分组数据 */
	group: SettingsGroupDto;
	/** 保存（带乐观锁 revision） */
	onSave: (group: SettingsGroup, value: Record<string, unknown>, revision: number) => Promise<void>;
	/** 保存成功（用于刷新分组数据与修订号） */
	onSaved: () => void;
}

/**
 * 单分组卡片：内部维护草稿，保存条仅在改动/保存中/失败时可见。
 */
const SettingsGroupCard: React.FC<SettingsGroupCardProps> = ({ group, onSave, onSaved }) => {
	/** 字段键 → 服务端当前值（保存成功后才推进，作为脏判定基线） */
	const serverDraft = useMemo(() => {
		const draft: Record<string, unknown> = {};
		for (const field of group.fields) {
			draft[field.key] = field.value;
		}
		return draft;
	}, [group.fields]);

	/** 当前草稿 */
	const [draft, setDraft] = useState<Record<string, unknown>>(serverDraft);
	/** 脏判定基线（保存成功后随之更新，避免保存条常驻） */
	const [baseline, setBaseline] = useState<Record<string, unknown>>(serverDraft);
	/** 是否保存中 */
	const [saving, setSaving] = useState(false);
	/** 保存失败文案 */
	const [error, setError] = useState<string | undefined>(undefined);

	// info 服务端数据变化（首次读取完成 / 保存后刷新）时重置草稿与基线
	useEffect(() => {
		setDraft(serverDraft);
		setBaseline(serverDraft);
	}, [serverDraft]);

	/** 是否有改动 */
	const dirty = useMemo(
		() => JSON.stringify(draft) !== JSON.stringify(baseline),
		[draft, baseline],
	);

	/** 字段变更 */
	const handleFieldChange = useCallback((key: string, next: unknown) => {
		setDraft((prev) => ({ ...prev, [key]: next }));
	}, []);

	/** 保存 */
	const handleSave = useCallback(async () => {
		setSaving(true);
		setError(undefined);
		try {
			await onSave(group.group, draft, group.history[0]?.revision ?? 0);
			// info 保存成功后推进脏判定基线，并刷新分组（历史与修订号同步）
			setBaseline(draft);
			onSaved();
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		} finally {
			setSaving(false);
		}
	}, [draft, group.group, group.history, onSave, onSaved]);

	/** 放弃改动 */
	const handleReset = useCallback(() => {
		setDraft(baseline);
		setError(undefined);
	}, [baseline]);

	return (
		<HarnessSection
			title={GROUP_LABEL[group.group]}
			desc={GROUP_DESC[group.group]}
			source={`GET /ai/superagent/settings → ${group.group}`}
		>
			<div className="harness-fields">
				{group.fields.map((field) => (
					<SettingsFieldEditor
						key={field.key}
						field={field}
						value={draft[field.key]}
						onChange={handleFieldChange}
					/>
				))}
			</div>
			{group.history.length > 0 ? (
				<div className="harness-field">
					<span className="harness-field-label">最近保存</span>
					<div className="harness-list">
						{group.history.slice(0, 3).map((item) => (
							<div key={item.revision} className="harness-kv">
								<span className="harness-chip">r{item.revision}</span>
								<span className="harness-muted">{item.origin}</span>
								<span className="harness-muted">{item.at}</span>
								<span className="harness-kv-value">{item.changes.join('、')}</span>
							</div>
						))}
					</div>
				</div>
			) : null}
			<SaveBar dirty={dirty} saving={saving} error={error} onSave={handleSave} onReset={handleReset} />
		</HarnessSection>
	);
};

/**
 * 设置页组件。
 */
export const SettingsPage: React.FC = () => {
	/** 设置数据（不轮询：配置改动由用户主动保存） */
	const { data, loading, error, refresh } = useSuperAgentPoll('GET settings', { intervalMs: 0 });
	/** 保存设置块 */
	const [, saveBlock] = useSuperAgentAction('PUT settings/:block');

	/** 保存一个分组 */
	const handleSave = useCallback(
		async (group: SettingsGroup, value: Record<string, unknown>, revision: number): Promise<void> => {
			const result = await saveBlock({
				params: { block: group },
				body: { value, revision },
			});
			if (!result) {
				throw new Error('保存失败，请稍后重试');
			}
		},
		[saveBlock],
	);

	/** 错误提示 */
	const errorText = error
		? error.kind === 'unreachable'
			? '后端服务不可达，请确认已启动'
			: `读取失败：${error.message}`
		: undefined;

	if (errorText) {
		return (
			<HarnessSection
				title="设置不可读"
				desc={errorText}
				source="GET /ai/superagent/settings"
			/>
		);
	}

	if (loading || !data) {
		return (
			<HarnessSection title="读取设置" desc="正在读取配置…" source="GET /ai/superagent/settings" />
		);
	}

	return (
		<>
			<HarnessSection
				title="当前策略"
				desc={`接受模式 ${data.acceptMode} · 策略版本 ${data.policyVersion} · 修订号 r${data.revision}`}
				source="GET /ai/superagent/settings"
			/>
			{data.groups.map((group) => (
				<SettingsGroupCard key={group.group} group={group} onSave={handleSave} onSaved={refresh} />
			))}
		</>
	);
};
