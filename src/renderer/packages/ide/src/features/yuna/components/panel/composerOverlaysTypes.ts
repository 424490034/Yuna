// info 面板内 Composer 浮层控制器契约（入参/输出），与实现分离便于挂载器与测试复用
import type {
	Dispatch,
	KeyboardEvent as ReactKeyboardEvent,
	RefObject,
	SetStateAction,
} from 'react';
import type { AtComposerSlot } from '../../hooks/useComposerAtMention';
import type { ComposerMode } from '../menus/ComposerPlusMenu';
import type { ComposerSegment } from '../../utils/composerSegments';
import type { YunaFolder } from '../../utils/workspaceFolders';
import type { DirEntry } from '../../explorer/types';
import type { WorkspaceFileSearchItem } from '../../hooks/useWorkspaceManager';
import type { AgentCustomization } from '../../types/agentSettingsTypes';
import type { PromptTemplateMenuItem } from '../../utils/composerSlashCommands';
import type { CapabilitySettings } from '../../../../../../../../shared/ide/capabilitySettings';
import type { ComposerAnchorSlot } from './ChatComposer';
import type { ComposerOverlaysConfig } from './ComposerOverlays';
import type { ComposerKnowledgeBasesControl } from './ComposerOverlays';

// info 控制器入参：输入区 refs、输入片段写回器与 + 菜单状态
export interface UseComposerOverlaysControllerParams {
	// info 当前输入槽位（决定 + 菜单锚点）
	slot: ComposerAnchorSlot;
	// info + 菜单展开态与写回
	plusMenuOpen: boolean;
	setPlusMenuOpen: Dispatch<SetStateAction<boolean>>;
	// info 当前输入模式（菜单高亮）
	composerMode: ComposerMode;
	// info 模式行选择回调（缺省仅关闭菜单，模式切换由后续任务接入）
	onSelectMode?: (mode: ComposerMode) => void;
	// info 输入片段写回器
	setComposerSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	setInlineResendSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	// info 富文本根 refs
	composerRichHeroRef: RefObject<HTMLDivElement | null>;
	composerRichBottomRef: RefObject<HTMLDivElement | null>;
	composerRichInlineRef: RefObject<HTMLDivElement | null>;
	// info + 菜单锚点 refs
	plusAnchorHeroRef: RefObject<HTMLDivElement | null>;
	plusAnchorBottomRef: RefObject<HTMLDivElement | null>;
	plusAnchorInlineRef: RefObject<HTMLDivElement | null>;
	// info 文件 chip 预览（打开工作区文件）
	onOpenFile?: (rel: string) => void;
	// info 宿主受控知识库选择（未传时控制器使用内部 hook）
	knowledgeBases?: ComposerKnowledgeBasesControl;
	// info 本轮联网搜索开关（宿主传入时 + 菜单展示切换行）
	webSearch?: boolean;
	onToggleWebSearch?: (next: boolean) => void;
	// info 文件树根列表（嵌入宿主多工作区 @ 浏览；未传时保持既有行为）
	folders?: readonly YunaFolder[];
	// info 根列表版本号（变化时校验当前文件树根是否仍存在）
	foldersVersion?: number;
	// info 按根读取目录条目（文件树逐级浏览）
	listDir?: (rootKey: string, rel: string) => Promise<{ entries: DirEntry[]; truncated: boolean; total: number } | null>;
	// info 项目内文件名搜索（文件树「在整个项目中搜索」行）
	searchFilesInRoot?: (query: string, rootKey: string, limit?: number) => Promise<WorkspaceFileSearchItem[]>;
	// info 嵌入宿主设置子集（未传时控制器回退 AppShell 设置上下文，IDE 主面板不传）
	composerSettings?: {
		mergedAgentCustomization: AgentCustomization;
		promptTemplates: PromptTemplateMenuItem[];
		capabilitySettings?: CapabilitySettings;
	};
}

// info 控制器输出：四菜单配置 + 输入区同步/键盘回调
export interface ComposerOverlaysControllerResult {
	// info 四菜单配置（由面板渲染）
	config: ComposerOverlaysConfig;
	// info 光标变化时同步浮层（URL > @ > 斜杠互斥）
	syncComposerOverlays: (root: HTMLElement, slot: AtComposerSlot) => void;
	// info 斜杠菜单键盘处理（返回是否已消费）
	slashCommandKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => boolean;
	// info 取回并清空「斜杠命令 Enter 采纳后待提交」标记
	consumePendingCommandSubmit: () => boolean;
	// info @ 菜单键盘处理（返回是否已消费）
	atMentionKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => boolean;
	// info URL 菜单键盘处理（返回是否已消费）
	urlCompletionKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => boolean;
}
