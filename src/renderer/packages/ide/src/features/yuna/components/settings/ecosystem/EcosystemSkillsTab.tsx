/**
 * 生态页·技能 Tab：来源筛选 + 技能编辑区（复用设置页技能区组件）。
 */

import { useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import type { AgentCustomization, AgentItemOrigin } from '../../../types/agentSettingsTypes';
import { SettingsSkillsSection } from '../SettingsSkillsSection';
import type { AgentLibraryFilter } from '../agentSettingsShared';

/** 组件入参 */
export interface EcosystemSkillsTabProps {
	/** 智能体配置 */
	value: AgentCustomization;
	/** 配置变更 */
	onChange: (next: AgentCustomization) => void;
	/** 工作区是否打开 */
	workspaceOpen: boolean;
	/** 新建技能入口 */
	onOpenSkillCreator?: () => void | Promise<void>;
	/** 打开磁盘技能文件 */
	onOpenWorkspaceSkillFile?: (relPath: string) => void | Promise<void>;
	/** 删除磁盘技能目录 */
	onDeleteWorkspaceSkillDisk?: (skillMdRelPath: string, origin: 'user' | 'project') => Promise<boolean>;
	/** 重新扫描磁盘技能 */
	onRefreshDiskSkills?: () => void;
	/** 市场安装后刷新继承技能 */
	onRefreshGlobalSkills?: () => void;
	/** 平台 shell */
	shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 技能 Tab
 */
export function EcosystemSkillsTab(props: EcosystemSkillsTabProps) {
	const {
		value,
		onChange,
		workspaceOpen,
		onOpenSkillCreator,
		onOpenWorkspaceSkillFile,
		onDeleteWorkspaceSkillDisk,
		onRefreshDiskSkills,
		onRefreshGlobalSkills,
		shell,
	} = props;
	const { t } = useI18n();
	const [libraryFilter, setLibraryFilter] = useState<AgentLibraryFilter>('all');
	const canAddProjectItem = libraryFilter !== 'project' || workspaceOpen;
	const originForNewItem = useMemo(
		() => (): AgentItemOrigin => (libraryFilter === 'project' ? 'project' : 'user'),
		[libraryFilter],
	);

	return (
		<div className="ref-settings-panel ref-settings-panel--agent">
			<div
				className="ref-settings-agent-scope-pills"
				role="tablist"
				aria-label={t('agentSettings.scopeFilterAria')}
			>
				{(['all', 'user', 'project'] as const).map((key) => (
					<button
						key={key}
						type="button"
						role="tab"
						aria-selected={libraryFilter === key}
						className={`ref-settings-agent-scope-pill ${libraryFilter === key ? 'is-active' : ''}`}
						onClick={() => setLibraryFilter(key)}
					>
						{key === 'all' ? t('agentSettings.scopeFilterAll') : null}
						{key === 'user' ? t('agentSettings.scopeFilterUser') : null}
						{key === 'project' ? t('agentSettings.scopeFilterProject') : null}
					</button>
				))}
			</div>
			<SettingsSkillsSection
				value={value}
				onChange={onChange}
				workspaceOpen={workspaceOpen}
				libraryFilter={libraryFilter}
				canAddProjectItem={canAddProjectItem}
				originForNewItem={originForNewItem}
				{...(onOpenSkillCreator ? { onOpenSkillCreator } : {})}
				{...(onOpenWorkspaceSkillFile ? { onOpenWorkspaceSkillFile } : {})}
				{...(onDeleteWorkspaceSkillDisk ? { onDeleteWorkspaceSkillDisk } : {})}
				{...(onRefreshDiskSkills ? { onRefreshDiskSkills } : {})}
				{...(onRefreshGlobalSkills ? { onRefreshGlobalSkills } : {})}
				shell={shell}
			/>
		</div>
	);
}
