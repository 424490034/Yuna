// info 面板内 Composer 浮层控制器：装配 + / @ / 斜杠 / URL 四套状态机与真实数据源
import { useCallback, useContext, useMemo, useRef, type Dispatch, type SetStateAction } from 'react';
import { useI18n } from '../../i18n';
import { useComposerAtMention, type AtComposerSlot } from '../../hooks/useComposerAtMention';
import { useComposerSlashCommand } from '../../hooks/useComposerSlashCommand';
import { useComposerUrlCompletion } from '../../hooks/useComposerUrlCompletion';
import { useComposerKnowledgeBases } from '../../hooks/useComposerKnowledgeBases';
import { useWebSearchAvailability } from '../../hooks/useWebSearchAvailability';
import { useComposerUrlSchemesLazy } from './useComposerUrlSchemesLazy';
import { extractInternalUrlContext } from '../../utils/composerUrlToken';
import { getAtMentionRange, type ModelAtMenuSource } from '../../utils/composerAtMention';
import { textBeforeCaretForAt } from '../../utils/composerRichDom';
import { projectModelSupportedSpeeds } from '../../../../../../../../shared/ai/modelSpeedCapability';
import type { ComposerSegment } from '../../utils/composerSegments';
import { skillMenuDescription } from '../../utils/composerSkillInvocations';
import {
	useAppShellSettingsOptional,
	useAppShellWorkspace,
} from '../shell/appShellContexts';
import {
	defaultAgentCustomization,
	type AgentCustomization,
} from '../../types/agentSettingsTypes';
import type { PromptTemplateMenuItem } from '../../utils/composerSlashCommands';
import type { ComposerOverlaysConfig } from './ComposerOverlays';
import { buildComposerOverlaysConfig, insertSkillSegment } from './composerOverlaysBuilders';
import { ComposerActionsContext } from '../shell/ComposerActionsContext';
import { useComposerMcpMenu } from './useComposerMcpMenu';
import { useComposerSlashExtras } from './useComposerSlashExtras';
import type {
	ComposerOverlaysControllerResult,
	UseComposerOverlaysControllerParams,
} from './composerOverlaysTypes';

// info 无置顶 git 文件的稳定空数组（避免每次渲染新建依赖）
const EMPTY_PATHS: string[] = [];
// info 文件 chip 预览的稳定空实现（宿主未提供打开能力时）
const NOOP_FILE_PREVIEW = (): void => undefined;
// info 嵌入宿主未提供设置时的稳定空技能/模板（斜杠菜单相应分区为空）
const EMPTY_PROMPT_TEMPLATES: PromptTemplateMenuItem[] = [];
const EMPTY_AGENT_CUSTOMIZATION: AgentCustomization = defaultAgentCustomization();

// info 组装面板内 Composer 浮层控制器
export function useComposerOverlaysController(
	params: UseComposerOverlaysControllerParams
): ComposerOverlaysControllerResult {
	const { t } = useI18n();
	// info 片段写回器提升为局部变量，回调依赖精确到 setter
	const { setComposerSegments, setInlineResendSegments } = params;
	// info 设置来源：嵌入宿主显式传入优先，其次 AppShell 设置上下文，最后空缺省
	const shellSettings = useAppShellSettingsOptional();
	const settingsSource = params.composerSettings ?? shellSettings;
	const mergedAgentCustomization = settingsSource?.mergedAgentCustomization ?? EMPTY_AGENT_CUSTOMIZATION;
	const promptTemplates = settingsSource?.promptTemplates ?? EMPTY_PROMPT_TEMPLATES;
	const capabilitySettings = settingsSource?.capabilitySettings;
	// info AppShell 设置上下文模型两件套旁路（undefined=宿主未提供设置，@ 菜单不出现模型分类）
	// info 嵌入宿主 composerSettings 契约不含模型字段，故从 shellSettings 直读而非合并后的 settingsSource
	const settingsModelEntries = shellSettings?.modelEntries;
	const settingsModelProviders = shellSettings?.modelProviders;
	const { workspace, searchFiles } = useAppShellWorkspace();
	// info 知识库列表与整库选中态（+ 菜单勾选，chip 与发送片段同源）
	// info 宿主传入受控对象时优先使用；内部 hook 同时停止刷新，避免重复列表请求
	const internalKnowledgeBases = useComposerKnowledgeBases(
		params.knowledgeBases ? false : params.plusMenuOpen
	);
	const knowledgeBases = params.knowledgeBases ?? internalKnowledgeBases;
	// info MCP 服务列表与启停/重试（真实 mcp:* 通道；菜单展开时拉取）
	const mcpMenu = useComposerMcpMenu(params.plusMenuOpen);
	// info 斜杠菜单扩展：客户端动作命令 + MCP 提示模板/资源
	const slashExtras = useComposerSlashExtras({
		composerMode: params.composerMode,
		onSelectMode: params.onSelectMode,
	});
	// info 联网搜索入口可用性（已开启且存在已填 Key 的搜索源；不可用时不展示入口）
	const { available: webSearchAvailable } = useWebSearchAvailability();

	// info internal-URL scheme 首次同步时拉取一次（未触发补全前不发请求）
	const { schemes: urlSchemes, ensureSchemes: ensureUrlSchemes } = useComposerUrlSchemesLazy();

	// info 按槽位选择输入片段写回器（inline 用于消息内编辑重发）
	const getSegmentsSetter = useCallback(
		(slot: AtComposerSlot): Dispatch<SetStateAction<ComposerSegment[]>> =>
			slot === 'inline' ? setInlineResendSegments : setComposerSegments,
		[setComposerSegments, setInlineResendSegments]
	);
	// info 富文本根 refs（三个槽位共享一套浮层状态机）
	const richRefs = useMemo(
		() => ({
			hero: params.composerRichHeroRef,
			bottom: params.composerRichBottomRef,
			inline: params.composerRichInlineRef,
		}),
		[params.composerRichHeroRef, params.composerRichBottomRef, params.composerRichInlineRef]
	);
	// info + 菜单与斜杠菜单共享的技能候选（设置中已启用且有 slug）
	const skills = useMemo(
		() =>
			(mergedAgentCustomization.skills ?? [])
				.filter((skill) => skill.enabled !== false && skill.slug.trim().length > 0)
				.map((skill) => ({
					id: skill.id,
					name: skill.name,
					slug: skill.slug.trim(),
					description: skillMenuDescription({
						description: skill.description,
						content: skill.content,
					}),
				})),
		[mergedAgentCustomization.skills]
	);

	// info 模型补全数据源（AH4）：AppShell 设置上下文的模型条目按提供商范式投影可用速度（未知=全允许）；
	// info 面板路径无角色分配数据源，置空；宿主无设置上下文时不提供模型分类
	const modelMenuSource = useMemo<ModelAtMenuSource | undefined>(() => {
		if (!settingsModelEntries) {
			return undefined;
		}
		const providerById = new Map(
			(settingsModelProviders ?? []).map((provider) => [provider.id, provider])
		);
		return {
			models: settingsModelEntries.map((entry) => {
				const supportedSpeeds = projectModelSupportedSpeeds(providerById.get(entry.providerId));
				return {
					id: entry.id,
					displayName: entry.displayName,
					...(supportedSpeeds ? { supportedSpeeds } : {}),
				};
			}),
			roleModels: {},
		};
	}, [settingsModelEntries, settingsModelProviders]);

	// info @ 提及菜单：文件搜索走真实工作区能力，知识库 chip 与 + 菜单选中集合同步
	const atMention = useComposerAtMention(getSegmentsSetter, richRefs, {
		gitChangedPaths: EMPTY_PATHS,
		currentThreadTitle: '',
		workspaceOpen: Boolean(workspace),
		searchFiles,
		onFileChipPreview: params.onOpenFile ?? NOOP_FILE_PREVIEW,
		onKnowledgeChipRemove: (kind, id) => {
			if (kind === 'base') {
				knowledgeBases.remove(Number(id));
			}
		},
		onKnowledgeBaseChipAdd: (id) => knowledgeBases.add(id),
		layoutMode: 'agent',
		// info 嵌入抽屉沿用全局电脑操作开关；无内置浏览器，@Browser 一律按外置语义
		computerEnabled: capabilitySettings?.computerEnabled === true,
		browserExternal: true,
		// info 模型与角色补全数据源：设置上下文两路合并（模型条目 + 辅助角色分配）
		modelMenuSource,
		// info 嵌入宿主多工作区文件树（harness 等传入；IDE 主面板走独立装配不受影响）
		folders: params.folders,
		foldersVersion: params.foldersVersion,
		listDir: params.listDir,
		searchFilesInRoot: params.searchFilesInRoot,
	});
	// info 输入区核心动作（含直接发送文本）：供子命令 Enter 直执复用，嵌入宿主无提供时退化为采纳
	const composerActions = useContext(ComposerActionsContext);
	// info 斜杠菜单：内置命令 + 设置中的用户命令/提示词模板 + MCP 提示模板/资源 + 技能
	const sectionLabels = useMemo(
		() => ({ commands: t('slashCmd.sectionCommands'), skills: t('slashCmd.sectionSkills') }),
		[t]
	);
	const slashCommand = useComposerSlashCommand(getSegmentsSetter, richRefs, {
		t,
		userCommands: mergedAgentCustomization.commands,
		promptTemplates,
		mcpEntries: slashExtras.mcpEntries,
		skills,
		sectionLabels,
		onRunClientCommand: slashExtras.runClientCommand,
		onRunInlineCommand: composerActions?.onSendText,
		onResolveMcpAsset: slashExtras.resolveMcpAsset,
	});
	// info internal-URL 补全菜单
	const urlCompletion = useComposerUrlCompletion(getSegmentsSetter, richRefs, {
		threadId: undefined,
		schemes: urlSchemes,
	});

	// info 控制器经 ref 读取，保证同步/键盘回调引用稳定
	const controllersRef = useRef({ atMention, slashCommand, urlCompletion });
	controllersRef.current = { atMention, slashCommand, urlCompletion };
	const schemesRef = useRef(urlSchemes);
	schemesRef.current = urlSchemes;
	const ensureSchemesRef = useRef(ensureUrlSchemes);
	ensureSchemesRef.current = ensureUrlSchemes;

	/** 光标变化/键入后同步浮层：URL 令牌优先，其次 @ 提及，最后斜杠菜单 */
	const syncComposerOverlays = useCallback((root: HTMLElement, slot: AtComposerSlot) => {
		ensureSchemesRef.current();
		const slice = textBeforeCaretForAt(root);
		const caret = slice.length;
		if (extractInternalUrlContext(slice, schemesRef.current)) {
			controllersRef.current.slashCommand.closeSlashMenu();
			controllersRef.current.atMention.closeAtMenu();
			controllersRef.current.urlCompletion.syncUrlFromRich(root, slot);
			return;
		}
		controllersRef.current.urlCompletion.closeUrlMenu();
		if (getAtMentionRange(slice, caret)) {
			controllersRef.current.slashCommand.closeSlashMenu();
			controllersRef.current.atMention.syncAtFromRich(root, slot);
			return;
		}
		controllersRef.current.atMention.syncAtFromRich(root, slot);
		controllersRef.current.slashCommand.syncSlashFromRich(root, slot);
	}, []);

	/** + 菜单插入技能 chip（替换行首已有技能调用，避免重复） */
	const handleInsertSkill = useCallback(
		(slug: string, name: string) => {
			setComposerSegments((prev) => insertSkillSegment(prev, slug, name) ?? prev);
		},
		[setComposerSegments]
	);

	/** + 菜单切换知识库：同步整库选中态与输入区 chip */
	const handleToggleKnowledgeBase = useCallback(
		(id: number) => {
			const base = knowledgeBases.bases.find((item) => item.id === id);
			const willSelect = !knowledgeBases.selectedIds.includes(id);
			knowledgeBases.toggle(id);
			if (base) {
				atMention.syncKnowledgeBaseChip(id, base.name, willSelect);
			}
		},
		[atMention, knowledgeBases]
	);

	// info 当前槽位对应的 + 菜单锚点
	const plusAnchorRef =
		params.slot === 'hero'
			? params.plusAnchorHeroRef
			: params.slot === 'inline'
				? params.plusAnchorInlineRef
				: params.plusAnchorBottomRef;
	// info 四菜单配置（锚点/打开状态/选择回调）
	const config = useMemo<ComposerOverlaysConfig>(
		() =>
			buildComposerOverlaysConfig({
				plusMenuOpen: params.plusMenuOpen,
				setPlusMenuOpen: params.setPlusMenuOpen,
				composerMode: params.composerMode,
				onSelectMode: params.onSelectMode,
				plusAnchorRef,
				skills,
				onInsertSkill: handleInsertSkill,
				webSearch: webSearchAvailable ? params.webSearch : undefined,
				onToggleWebSearch: webSearchAvailable ? params.onToggleWebSearch : undefined,
				knowledgeBases: knowledgeBases.bases,
				knowledgeBasesLoading: knowledgeBases.loading,
				knowledgeBasesError: knowledgeBases.error,
				selectedKnowledgeBaseIds: knowledgeBases.selectedIds,
				onToggleKnowledgeBase: handleToggleKnowledgeBase,
				mcpServers: mcpMenu.servers,
				mcpLoading: mcpMenu.loading,
				mcpError: mcpMenu.error,
				onReloadMcp: mcpMenu.reload,
				onToggleMcpServer: mcpMenu.toggle,
				onRetryMcpServer: mcpMenu.retry,
				atMention,
				slashCommand,
				urlCompletion,
			}),
		[
			atMention,
			handleInsertSkill,
			handleToggleKnowledgeBase,
			knowledgeBases.bases,
			knowledgeBases.error,
			knowledgeBases.loading,
			knowledgeBases.selectedIds,
			mcpMenu.error,
			mcpMenu.loading,
			mcpMenu.reload,
			mcpMenu.retry,
			mcpMenu.servers,
			mcpMenu.toggle,
			params.composerMode,
			params.onSelectMode,
			params.plusMenuOpen,
			params.setPlusMenuOpen,
			params.onToggleWebSearch,
			params.webSearch,
			plusAnchorRef,
			skills,
			slashCommand,
			urlCompletion,
			webSearchAvailable,
		]
	);

	return {
		config,
		syncComposerOverlays,
		slashCommandKeyDown: slashCommand.handleSlashKeyDown,
		consumePendingCommandSubmit: slashCommand.consumePendingCommandSubmit,
		atMentionKeyDown: atMention.handleAtKeyDown,
		urlCompletionKeyDown: urlCompletion.handleUrlKeyDown,
	};
}
