// 侧边对话 Tab 实例：常驻挂载 useSideConversationChat（保持并行流式），非激活 Tab 以 display:none 保活
import { useCallback, useMemo, useState } from 'react';
import {
	useSideConversationChat,
	type SideConversationChatDeps,
} from '../../hooks/sideConversationChat/useSideConversationChat';
import type { SideConversationTab } from '../../../../../../agent-chat/src/types/threadTypes';
import type { ComposerScope } from '../../../../../../agent-chat/src/utils/composerStore';
import type { ComposerLineRange } from '../../../../../../agent-chat/src/utils/composerSegments';
import type { SideConversationVariant } from './SideConversationHost';
import { SideConversationPanel } from './SideConversationPanel';

export interface SideConversationTabInstanceProps {
	/** 窗口 shell（invoke / subscribeChat） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 本 Tab 数据 */
	tab: SideConversationTab;
	/** 宿主变体（agent 三栏 / editor 覆盖层） */
	variant: SideConversationVariant;
	/** 是否为当前激活 Tab（非激活保活不渲染交互） */
	isActive: boolean;
	/** 父线程上下文摘要是否仍在后台生成 */
	contextPending?: boolean;
	/** 宿主注入依赖 */
	deps: SideConversationChatDeps;
	/** 摘要回传：填入主对话输入框 */
	onSummaryInsert: (summary: string) => void;
	/** 请求关闭本 Tab（上层接确认弹窗） */
	onCloseRequest: () => void;
	/** 输入区「新建会话」：新建一条侧边对话 */
	onCreateSide: () => void;
	/** 点击消息内文件 chip 打开工作区文件（宿主穿透，选填） */
	onFileClick?: (relPath: string, lineRange?: ComposerLineRange) => void;
	/** 助手正文内文件 chip 打开（宿主穿透，选填） */
	onOpenAgentFile?: (
		relPath: string,
		line?: number,
		end?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	/** 助手正文内命令点击执行（宿主穿透，选填） */
	onRunCommand?: (cmd: string) => void;
	/** 分叉/回退成功后切换主会话（宿主穿透，选填） */
	onOpenThread?: (threadId: string) => void;
}

/** 单个侧边 Tab 的常驻会话实例 */
export function SideConversationTabInstance({
	shell,
	tab,
	variant,
	isActive,
	contextPending = false,
	deps,
	onSummaryInsert,
	onCloseRequest,
	onCreateSide,
	onFileClick,
	onOpenAgentFile,
	onRunCommand,
	onOpenThread,
}: SideConversationTabInstanceProps) {
	/** 本 Tab 模型覆盖态（内存级，Tab 关闭即失效） */
	const [modelOverride, setModelOverride] = useState<string | undefined>(undefined);
	/** 覆盖后的会话依赖（send 走当前生效模型；空串覆盖需继续回落主对话模型） */
	const effectiveDeps = useMemo(
		() => ({ ...deps, currentThreadModelId: modelOverride || deps.currentThreadModelId }),
		[deps, modelOverride],
	);
	/** 本 Tab 独立流式会话（与其他 Tab / 主对话互不串流；非激活暂停订阅渲染） */
	const chat = useSideConversationChat({
		shell,
		threadId: tab.threadId,
		deps: effectiveDeps,
		active: isActive,
	});
	/** 输入片段作用域：按线程隔离草稿 */
	const composerScope: ComposerScope = `side:${tab.threadId}`;
	/** 当前生效模型 id（胶囊展示 + 选择器选中态）：覆盖优先，空串回落主对话模型/全局默认 */
	const selectedModelId = modelOverride || deps.currentThreadModelId || deps.defaultModel;
	/** 选择模型：写入本 Tab 覆盖态 */
	const handleSelectModel = useCallback(
		(modelId: string) => setModelOverride(modelId),
		[],
	);
	/** 摘要回传透传（保持宿主回调引用） */
	const handleSummaryInsert = useCallback(
		(summary: string) => onSummaryInsert(summary),
		[onSummaryInsert],
	);

	return (
		<div
			className={`ref-side-conversation-panel-slot${variant === 'editor' ? ' is-editor' : ''}`}
			style={isActive ? undefined : { display: 'none' }}
			hidden={!isActive}
		>
			<SideConversationPanel
				tab={tab}
				chat={chat}
				contextPending={contextPending}
				composerScope={composerScope}
				modelEntries={deps.modelEntries}
				selectedModelId={selectedModelId}
				onSelectModel={handleSelectModel}
				onClose={onCloseRequest}
				onSummaryInsert={handleSummaryInsert}
				onNewThread={onCreateSide}
				onFileClick={onFileClick}
				onOpenAgentFile={onOpenAgentFile}
				onRunCommand={onRunCommand}
				onOpenThread={onOpenThread}
				shell={shell}
			/>
		</div>
	);
}
