/** 工具大文本外置到本机会话存储，并生成可回读的官方策略提示。 */

import { SpillLocator, type SpillRef } from '@deepseek-ai/dsh-spill';
import {
	discoverDefaultRoots,
	privateRoot,
	saveTextFile,
	sweepSpillRoots,
} from '@deepseek-ai/dsh-spill-local';
import { formatSpillNotice } from '@deepseek-ai/dsh-spill-policy/notice';

/** 外置文本保留期限 */
const SPILL_RETENTION_DAYS = 30;

/** 是否已安排过期清理 */
let cleanupStarted = false;

/** 启动一次不阻塞请求的过期 spill 清理 */
function scheduleSpillCleanup(root: string): void {
	if (cleanupStarted) return;
	cleanupStarted = true;
	const warn = (message: string): void => {
		console.warn(`[dsh-spill] ${message}`);
	};
	void discoverDefaultRoots(warn).then((paths) => sweepSpillRoots({
		roots: [
			...paths.filter((item) => item !== root).map((item) => ({ path: item, pruneWhenEmpty: true })),
			{ path: root, pruneWhenEmpty: false },
		],
		cutoffMs: Date.now() - SPILL_RETENTION_DAYS * 24 * 60 * 60 * 1000,
		warn,
	})).catch(() => undefined);
}

/** 外置结果 */
export interface PersistedToolText {
	/** 完整文本定位器 */
	locator: string;
	/** 完整内容字节数 */
	bytes: number;
	/** 可附加到模型可见件的省略与回读提示 */
	notice: string;
}

/** 保存一段完整工具文本并按官方提示格式生成回读通知 */
export async function spillToolText(input: {
	sessionId: string;
	toolName: string;
	content: string;
	root?: string;
}): Promise<PersistedToolText> {
	const root = input.root ?? privateRoot();
	// info 首次写入触发一次性清理，后续同进程调用不再扫描目录
	if (!input.root) {
		scheduleSpillCleanup(root);
	}
	const saved = await saveTextFile({
		root,
		sessionId: input.sessionId || 'default',
		suggestedName: `${input.toolName || 'tool'}.txt`,
		content: input.content,
	});
	const locator = SpillLocator(saved.path);
	const ref: Pick<SpillRef, 'locator' | 'retrievalHint'> = {
		locator,
		retrievalHint: 'Use read with offset/limit, or grep this path to search within it.',
	};
	return {
		locator: saved.path,
		bytes: saved.bytes,
		notice: formatSpillNotice({ kind: 'exact', count: saved.bytes }, ref),
	};
}
