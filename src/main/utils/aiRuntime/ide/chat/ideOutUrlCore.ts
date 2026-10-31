/**
 * out:// 协议 handler：回合中向用户展示回复的 write-only 通道。
 *
 * URL 形态：out://（路径被忽略，无任何存储）；写入 Markdown 即作为回复展示给用户，
 * 不结束当前回合——用于任务中途回答用户提问或按要求汇报进度。
 * 门禁：会话回复通道可达（装配侧按会话交互事实注入）才可写/广告；
 * 子代理（taskDepth>0）恒拒。上限 64 KiB。
 */
import { resolvePromptText } from '../prompts/builtinPromptCatalog';
import type {
	InternalResource,
	InternalUrl,
	InternalWriteResult,
	ProtocolHandler,
	SchemeHost,
	SchemeSpec,
	UrlToolTier,
	WriteContext,
} from './ideUrlRouterTypes';

/** 最大回复体（UTF-8 64 KiB） */
const MAX_REPLY_BYTES = 64 * 1024;

/** 回复通道关闭文案（tier 拒绝与 write 门共用） */
const DISABLED =
	"out:// is off in this session; reply in your final message instead.";

/** 子代理不可经 out:// 回复（结果通道回报） */
const SUBAGENT =
	'Subagents cannot reply to the user through out://; report through your result instead.';

/** out:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-out.md 一致） */
const FALLBACK_OUT_PROMPT_DOC = [
	'out://：write Markdown（≤64 KiB）向用户展示回合中回复，不结束当前回合；用于任务中途回答提问或按要求汇报进度后继续工作。',
	'仅主会话可用；子代理不可用。读取 out:// 不被允许（write-only）。',
	'bash 输出可经 `> out://` / `>> out://` 重定向投递，回复展示为对话中的 assistant 文本（正常不随命令结果回显；线程无注入缝时兜底回显）；仅主会话可用，同样 64 KiB 上限。',
].join('\n');

/**
 * 解析 out:// 文档面文案：内置提示词目录优先，缺条目回退内置文本。
 * @returns 生效文案
 */
function resolveOutPromptDoc(): string {
	try {
		return resolvePromptText('url.out')?.text ?? FALLBACK_OUT_PROMPT_DOC;
	} catch {
		return FALLBACK_OUT_PROMPT_DOC;
	}
}

/** out:// 文档面（数据源=urlscheme/url-out.md） */
const OUT_PROMPT_DOC = resolveOutPromptDoc();

/** 模块级回复通道可达状态（装配侧按轮次会话事实注入） */
let outRepliesActive = false;

/**
 * 注入回复通道可达状态（buildIdeXdevRuntime 按会话交互事实每轮调用）。
 * @param active 会话回复是否可达用户
 */
export function setOutRepliesActive(active: boolean): void {
	outRepliesActive = active;
}

/**
 * 读取当前回复通道状态（测试与诊断用）。
 * @returns 可达时 true
 */
export function isOutRepliesActive(): boolean {
	return outRepliesActive;
}

/**
 * 计算拒绝原因；undefined 表示可回复。
 * @param taskDepth 调用会话的子代理深度
 * @returns 拒绝原因文案；可回复时 undefined
 */
function refusal(taskDepth: number | undefined): string | undefined {
	if ((taskDepth ?? 0) > 0) return SUBAGENT;
	if (!outRepliesActive) return DISABLED;
	return undefined;
}

/**
 * out:// 写审批档位：通道关闭时 deny（门禁即拒不弹审批）；可达时 read 恒放行。
 * 子代理深度在 write 钩子内拒绝（tier 签名无 taskDepth）。
 * @returns 审批决策
 */
function replyTier(): UrlToolTier | { tier: UrlToolTier; policy: 'deny'; reason: string } {
	if (!outRepliesActive) return { tier: 'read', policy: 'deny', reason: DISABLED };
	return 'read';
}

/**
 * out:// 协议 handler。
 */
export class IdeOutUrlHandler implements ProtocolHandler {
	readonly scheme = 'out';
	readonly spec: SchemeSpec = {
		backing: 'device',
		selectors: 'none',
		immutable: true,
		write: {
			via: 'handler',
			payload: 'verbatim',
			// info 仅产生对等回复，不改工作区（只读模式放行）
			scope: 'reply',
			tier: () => replyTier(),
			maxBytes: MAX_REPLY_BYTES,
		},
	};

	/** 文档面：仅回复可达用户的会话广告 */
	promptDoc(host: SchemeHost): string | undefined {
		return host.outReplies ? OUT_PROMPT_DOC : undefined;
	}

	/**
	 * 恒拒绝读取（write-only 通道，无任何存储）。
	 * @throws 始终抛出模型可读错误
	 */
	async resolve(url: InternalUrl): Promise<InternalResource> {
		throw new Error(
			`out:// is write-only; reading it is not allowed. Write Markdown to it to show the user a reply: ${url.href}`,
		);
	}

	/**
	 * 接受回复：门禁（子代理/通道关闭）→ 非空校验 → 64 KiB 上限 → 成功回执。
	 * @param _url 已解析 URL（路径被忽略）
	 * @param content 回复 Markdown
	 * @param context 写上下文（taskDepth 门禁数据源）
	 * @returns 写结果（useless 标记：模型侧不重复尝试）
	 */
	async write(
		_url: InternalUrl,
		content: string,
		context?: WriteContext,
	): Promise<InternalWriteResult> {
		const reason = refusal(context?.taskDepth);
		if (reason) throw new Error(reason);
		if (!content || content.trim().length === 0) {
			throw new Error('out:// needs non-empty Markdown content.');
		}
		const bytes = Buffer.byteLength(content, 'utf8');
		if (bytes > MAX_REPLY_BYTES) {
			throw new Error(
				`out:// replies are capped at ${MAX_REPLY_BYTES / 1024} KiB (got ${bytes} bytes); shorten it or split it up.`,
			);
		}
		return { content: [{ type: 'text', text: 'Shown to the user.' }], useless: true };
	}
}
