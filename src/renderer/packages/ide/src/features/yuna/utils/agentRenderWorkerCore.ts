/**
 * 渲染 worker 纯逻辑：不接触 Worker 全局对象，便于在主线程测试直接调用。
 *
 * 职责：
 * - diff 任务：拆分 unified diff 并逐行分类，超上限按行截断；
 * - 高亮任务：Shiki 整段代码高亮，超字符/行/单行上限时降级为纯文本。
 */
import { classifyUnifiedDiffLines } from '../../../../../agent-chat/src/utils/unifiedDiffLines';
import {
	AGENT_RENDER_MAX_DIFF_CHARS,
	AGENT_RENDER_MAX_HIGHLIGHT_CHARS,
	exceedsRenderLineLimits,
	truncateDiffAtLine,
	type AgentRenderDiffResult,
	type AgentRenderHighlightResult,
	type AgentRenderTask,
	type AgentRenderResult,
} from '../../../../../agent-chat/src/utils/agentRenderWorkerProtocol';
import {
	ensureAgentFilePreviewLang,
	getAgentFilePreviewHighlighter,
	shikiTextToInlineHtml,
} from '../../../../../agent-chat/src/utils/agentFilePreviewShiki';
import type { EffectiveColorScheme } from '../../../../../agent-chat/src/utils/colorMode';

/** diff 任务：拆分 + 分类，超过字符上限时截断并标记 */
function runDiffTask(diff: string): AgentRenderDiffResult {
	if (diff.length > AGENT_RENDER_MAX_DIFF_CHARS) {
		const lines = truncateDiffAtLine(diff, AGENT_RENDER_MAX_DIFF_CHARS).split('\n');
		return { kind: 'diff', lines, kinds: classifyUnifiedDiffLines(lines), truncated: true };
	}
	const lines = diff.split('\n');
	return { kind: 'diff', lines, kinds: classifyUnifiedDiffLines(lines), truncated: false };
}

/** 高亮任务：先做上限降级判断，再动态加载 Shiki，失败交由调用方回退 */
async function runHighlightTask(
	text: string,
	lang: string,
	colorScheme: EffectiveColorScheme
): Promise<AgentRenderHighlightResult> {
	if (text.length === 0) {
		return { kind: 'highlight', html: '', lang, degraded: false };
	}
	if (text.length > AGENT_RENDER_MAX_HIGHLIGHT_CHARS || exceedsRenderLineLimits(text)) {
		return { kind: 'highlight', html: '', lang, degraded: true };
	}
	const highlighter = await getAgentFilePreviewHighlighter();
	const resolvedLang = await ensureAgentFilePreviewLang(lang);
	const html = shikiTextToInlineHtml(highlighter, text, resolvedLang, colorScheme);
	return { kind: 'highlight', html, lang: resolvedLang, degraded: false };
}

/** 执行单个渲染任务（worker 入口与测试共用） */
export async function runAgentRenderTask(task: AgentRenderTask): Promise<AgentRenderResult> {
	if (task.kind === 'diff') {
		return runDiffTask(task.diff);
	}
	return runHighlightTask(task.text, task.lang, task.colorScheme);
}
