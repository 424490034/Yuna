/**
 * EditorTabInteractionSettings — tab 细节交互设置卡（showTabIndex/wrapTabs/scrollToSwitchTabs）。
 * 设置独立存键持久化（editorTabSettings），本组件为唯一写入口。
 */
import { useState } from 'react';
import { useI18n } from '../../../i18n';
import {
	loadTabInteractionSettings,
	saveTabInteractionSettings,
	type TabInteractionSettings,
} from '../../../utils/editorTabSettings';

/** 设置卡入参 */
type Props = Record<string, never>;

/** tab 细节交互设置卡 */
export function EditorTabInteractionSettings(_props: Props) {
	const { t } = useI18n();
	// tab 交互设置（独立存键持久化）
	const [tabInteraction, setTabInteraction] = useState<TabInteractionSettings>(loadTabInteractionSettings);

	/** 局部更新 tab 交互设置并持久化 */
	const patchTabInteraction = (patch: Partial<TabInteractionSettings>): void => {
		setTabInteraction((prev) => {
			const next = { ...prev, ...patch };
			saveTabInteractionSettings(next);
			return next;
		});
	};

	/** 单个开关卡（标题 + 描述 + 开关） */
	const ToggleCard = ({
		title,
		desc,
		value,
		onToggle,
	}: {
		title: string;
		desc: string;
		value: boolean;
		onToggle: () => void;
	}) => (
		<div className="ref-settings-agent-card">
			<div className="ref-settings-agent-card-row">
				<div>
					<div className="ref-settings-agent-card-title">{title}</div>
					<p className="ref-settings-agent-card-desc">{desc}</p>
				</div>
				<button
					type="button"
					role="switch"
					aria-checked={value}
					className={`ref-settings-toggle ${value ? 'is-on' : ''}`}
					onClick={onToggle}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>
		</div>
	);

	return (
		<>
			<ToggleCard
				title={t('editorSettings.showTabIndex')}
				desc={t('editorSettings.showTabIndexDesc')}
				value={tabInteraction.showTabIndex}
				onToggle={() => patchTabInteraction({ showTabIndex: !tabInteraction.showTabIndex })}
			/>
			<ToggleCard
				title={t('editorSettings.wrapTabs')}
				desc={t('editorSettings.wrapTabsDesc')}
				value={tabInteraction.wrapTabs}
				onToggle={() => patchTabInteraction({ wrapTabs: !tabInteraction.wrapTabs })}
			/>
			<ToggleCard
				title={t('editorSettings.scrollToSwitchTabs')}
				desc={t('editorSettings.scrollToSwitchTabsDesc')}
				value={tabInteraction.scrollToSwitchTabs}
				onToggle={() => patchTabInteraction({ scrollToSwitchTabs: !tabInteraction.scrollToSwitchTabs })}
			/>
		</>
	);
}
