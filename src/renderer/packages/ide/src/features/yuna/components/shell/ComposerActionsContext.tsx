import { createContext, type ReactNode } from 'react';
import type { ComposerHistoryHit } from '../../hooks/useComposerInputHistory';
import type { ComposerLineRange, ComposerSegment } from '../../utils/composerSegments';
import type { TerminalSelectionSnapshot } from '../../utils/terminalSnapshot';

/** 聊天输入区核心动作：由 App 注入，避免经 sharedComposerProps 每层传递新函数引用 */
export type ComposerActionsValue = {
	/** 发送当前草稿；需要等待宿主接受结果时返回 Promise。 */
	onSend: () => void | Promise<void>;
	/** 以指定文本直接发送（语音转写等纯文本入口；可返回 Promise 以支持失败回退） */
	onSendText?: (text: string) => void | Promise<void>;
	/** 以指定结构化片段直接发送；DSH 模型化提交用它避免先把 chip 降级回草稿。 */
	onSendSegments?: (segments: ComposerSegment[]) => void | Promise<void>;
	onAbort: () => void;
	onNewThread: () => void;
	onExplorerOpenFile: (rel: string, lineRange?: ComposerLineRange) => void;
	/** 输入历史浏览（↑ 取更旧一条 / ↓ 回退；返回条目 + 光标锚点；null 表示无可切换内容） */
	onComposerHistory?: (dir: 1 | -1) => ComposerHistoryHit | null;
	/** 是否处于历史浏览态（空态门控：浏览态外有内容时 ↑↓ 纯光标移动） */
	isBrowsingComposerHistory?: () => boolean;
	/**
	 * 终端选区「添加到对话」：把快照落盘为工作区文件并插入文件引用
	 * （与资源管理器右键同落位；未提供时终端不展示该入口）
	 */
	insertTerminalSnapshot?: (snapshot: TerminalSelectionSnapshot) => void | Promise<void>;
};

export const ComposerActionsContext = createContext<ComposerActionsValue | null>(null);

export function ComposerActionsProvider({
	value,
	children,
}: {
	value: ComposerActionsValue;
	children: ReactNode;
}) {
	return <ComposerActionsContext.Provider value={value}>{children}</ComposerActionsContext.Provider>;
}
