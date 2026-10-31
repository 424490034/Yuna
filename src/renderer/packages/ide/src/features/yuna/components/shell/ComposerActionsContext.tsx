import { createContext, type ReactNode } from 'react';
import type { UserMessagePart } from '../../utils/messageParts';
import type { ComposerLineRange } from '../../utils/composerSegments';
import type { TerminalSelectionSnapshot } from '../../utils/terminalSnapshot';

/** 聊天输入区核心动作：由 App 注入，避免经 sharedComposerProps 每层传递新函数引用 */
export type ComposerActionsValue = {
	onSend: () => void;
	/** 以指定文本直接发送（语音转写等纯文本入口） */
	onSendText?: (text: string) => void;
	onAbort: () => void;
	onNewThread: () => void;
	onExplorerOpenFile: (rel: string, lineRange?: ComposerLineRange) => void;
	/** 输入历史浏览（↑ 取更旧一条 / ↓ 回退；[] 表示清空回末端空态；null 表示无可切换内容） */
	onComposerHistory?: (dir: 1 | -1, current: UserMessagePart[]) => UserMessagePart[] | null;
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
