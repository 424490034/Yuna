import { createContext, type ReactNode } from 'react';
import type { UserMessagePart } from '../../utils/messageParts';
import type { ComposerLineRange } from '../../utils/composerSegments';

/** 聊天输入区核心动作：由 App 注入，避免经 sharedComposerProps 每层传递新函数引用 */
export type ComposerActionsValue = {
	onSend: () => void;
	onAbort: () => void;
	onNewThread: () => void;
	onExplorerOpenFile: (rel: string, lineRange?: ComposerLineRange) => void;
	/** 输入历史浏览（↑ 取更旧一条 / ↓ 回退；[] 表示清空回末端空态；null 表示无可切换内容） */
	onComposerHistory?: (dir: 1 | -1, current: UserMessagePart[]) => UserMessagePart[] | null;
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
