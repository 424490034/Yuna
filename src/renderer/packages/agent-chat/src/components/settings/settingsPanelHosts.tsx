/**
 * 设置页按域面板宿主：宿主自身无域值 props，仅订阅所属设置域。
 * 无关域更新不重渲染宿主，切换到该导航时才挂载对应面板。
 */

import { Suspense, lazy, memo } from 'react';
import { useI18n } from '../../i18n';
import {
	useAgentsSettingsDomain,
	useCapabilitySettingsDomain,
	useGeneralSettingsDomain,
	useModelsSettingsDomain,
	useSearchSettingsDomain,
	useToolsSettingsDomain,
} from './settingsDomains';
import { SettingsPanelSkeleton } from './SettingsPanelSkeleton';
import type { GeneralSettingsTabId } from './general/GeneralSettingsPanel';
import type { ModelsSettingsTabId } from './models/ModelsSettingsPanel';
import type { AgentsSettingsTabId } from './agents/AgentsSettingsPanel';
import type { SearchSettingsTabId } from './search/SearchSettingsPanel';
import type { ToolsSettingsTabId } from './tools/ToolsSettingsPanel';

const GeneralSettingsPanel = lazy(() =>
	import('./general/GeneralSettingsPanel').then((m) => ({ default: m.GeneralSettingsPanel })),
);
const ModelsSettingsPanel = lazy(() =>
	import('./models/ModelsSettingsPanel').then((m) => ({ default: m.ModelsSettingsPanel })),
);
const AgentsSettingsPanel = lazy(() =>
	import('./agents/AgentsSettingsPanel').then((m) => ({ default: m.AgentsSettingsPanel })),
);
const SearchSettingsPanel = lazy(() =>
	import('./search/SearchSettingsPanel').then((m) => ({ default: m.SearchSettingsPanel })),
);
const ToolsSettingsPanel = lazy(() =>
	import('./tools/ToolsSettingsPanel').then((m) => ({ default: m.ToolsSettingsPanel })),
);
const SettingsExternalCallsPanel = lazy(() =>
	import('./external/SettingsExternalCallsPanel').then((m) => ({ default: m.SettingsExternalCallsPanel })),
);

/** 通用设置面板入参 */
interface GeneralPanelHostProps {
	/** 初始 tab（旧导航重定向落点） */
	initialTab?: GeneralSettingsTabId;
}

/** 通用设置面板宿主：仅订阅通用域与语言上下文 */
export const GeneralPanelHost = memo(function GeneralPanelHost(props: GeneralPanelHostProps) {
	const domain = useGeneralSettingsDomain();
	const { locale, setLocale } = useI18n();
	return (
		<Suspense fallback={<SettingsPanelSkeleton />}>
			<GeneralSettingsPanel {...domain} initialTab={props.initialTab} locale={locale} setLocale={setLocale} />
		</Suspense>
	);
});

/** 模型设置面板入参 */
interface ModelsPanelHostProps {
	/** 初始 tab */
	initialTab?: ModelsSettingsTabId;
	/** 当前会话 id */
	threadId?: string | null;
}

/** 模型设置面板宿主：仅订阅模型域 */
export const ModelsPanelHost = memo(function ModelsPanelHost(props: ModelsPanelHostProps) {
	const domain = useModelsSettingsDomain();
	const { locale } = useI18n();
	return (
		<Suspense fallback={<SettingsPanelSkeleton />}>
			<ModelsSettingsPanel {...domain} initialTab={props.initialTab} locale={locale} threadId={props.threadId} />
		</Suspense>
	);
});

/** 智能体设置面板入参 */
interface AgentsPanelHostProps {
	/** 初始 tab */
	initialTab?: AgentsSettingsTabId;
	/** 当前会话 id */
	threadId?: string | null;
}

/** 智能体设置面板宿主：仅订阅智能体域 */
export const AgentsPanelHost = memo(function AgentsPanelHost(props: AgentsPanelHostProps) {
	const domain = useAgentsSettingsDomain();
	return (
		<Suspense fallback={<SettingsPanelSkeleton />}>
			<AgentsSettingsPanel {...domain} initialTab={props.initialTab} threadId={props.threadId ?? undefined} />
		</Suspense>
	);
});

/** 搜索设置面板入参 */
interface SearchPanelHostProps {
	/** 初始 tab */
	initialTab?: SearchSettingsTabId;
}

/** 搜索设置面板宿主：仅订阅搜索域 */
export const SearchPanelHost = memo(function SearchPanelHost(props: SearchPanelHostProps) {
	const domain = useSearchSettingsDomain();
	return (
		<Suspense fallback={<SettingsPanelSkeleton />}>
			<SearchSettingsPanel {...domain} initialTab={props.initialTab} />
		</Suspense>
	);
});

/** 外部调用设置面板宿主：仅订阅能力域 */
export const ExternalCallsPanelHost = memo(function ExternalCallsPanelHost() {
	const domain = useCapabilitySettingsDomain();
	return (
		<Suspense fallback={<SettingsPanelSkeleton />}>
			<SettingsExternalCallsPanel
				value={domain.capabilitySettings}
				onChange={domain.onChangeCapabilitySettings}
				shell={domain.shell}
			/>
		</Suspense>
	);
});

/** 工具设置面板入参 */
interface ToolsPanelHostProps {
	/** 初始 tab */
	initialTab?: ToolsSettingsTabId;
}

/** 工具设置面板宿主：仅订阅工具域（shell） */
export const ToolsPanelHost = memo(function ToolsPanelHost(props: ToolsPanelHostProps) {
	const domain = useToolsSettingsDomain();
	return (
		<Suspense fallback={<SettingsPanelSkeleton />}>
			<ToolsSettingsPanel shell={domain.shell} initialTab={props.initialTab} />
		</Suspense>
	);
});
