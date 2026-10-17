/**
 * history:// 协议 handler：IDE 会话转录（索引 + 单线程 markdown）。
 *
 * URL 形态：
 * - history://：全部线程索引
 * - history://<threadId>：单线程转录 markdown
 *
 * 数据源经 HistoryRecordProvider 缝注入（对接 chatRpc 持久化快照，
 * 避免本模块反向依赖 chatRpc 大文件；装配侧每轮注入当前窗口快照视图）。
 */
import * as fs from 'node:fs/promises';

import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';
import { HISTORY_PROMPT_DOC } from './ideUrlPromptDocs';
import { sessionFilesFromDisk } from '../registry/registryHelpersCore';
import { resolveThreadArtifactsDir } from '../registry/sessionAnchorCore';

/** 会话转录条目（provider 供给的最小形状） */
export interface IdeHistoryThread {
	/** 线程 id */
	id: string;
	/** 线程标题 */
	title: string;
	/** 创建时间戳 */
	createdAt: number;
	/** 更新时间戳 */
	updatedAt: number;
}

/** 会话消息条目（provider 供给的最小形状） */
export interface IdeHistoryMessage {
	/** 角色（user/assistant） */
	role: string;
	/** 正文文本 */
	content: string;
}

/** 历史记录提供方缝（chatRpc 适配器实现） */
export interface HistoryRecordProvider {
	/** 全部线程列表（按更新时间倒序由提供方负责） */
	listThreads(): IdeHistoryThread[];
	/** 读取单线程消息；线程不存在返回 undefined */
	getMessages(threadId: string): IdeHistoryMessage[] | undefined;
	/** 当前焦点线程 id（无则 undefined） */
	getCurrentThreadId?(): string | undefined;
}

/** 进程级提供方（装配侧注入） */
let historyProvider: HistoryRecordProvider | undefined;

/**
 * 注入历史记录提供方。
 * @param provider 提供方实现
 */
export function setHistoryRecordProvider(provider: HistoryRecordProvider | undefined): void {
	historyProvider = provider;
}

// info 取调用会话线程 id（磁盘兜底扫描的 preferredDir 来源）
function callerThreadId(context?: ResolveContext): string {
  return context?.session?.threadId ?? context?.sessionId ?? '';
}

// info 调用会话的工件目录锚点（无线程时 undefined，退注册表全量目录）
function preferredArtifactsDir(context?: ResolveContext): string | undefined {
  const threadId = callerThreadId(context);
  return threadId ? resolveThreadArtifactsDir(threadId) : undefined;
}

// info 磁盘转录 id → 文件路径（大小写不敏感命中）
async function findDiskTranscript(
  preferredDir: string | undefined,
  id: string,
): Promise<{ id: string; path: string } | undefined> {
  try {
    const files = await sessionFilesFromDisk(preferredDir);
    const lower = id.toLowerCase();
    for (const [candidateId, filePath] of files) {
      if (candidateId.toLowerCase() === lower) {
        return { id: candidateId, path: filePath };
      }
    }
  } catch {
    // info 磁盘不可读：无磁盘兜底
  }
  return undefined;
}

// info 渲染磁盘转录（agent 已不在内存的会话兜底）
function renderDiskTranscript(id: string, content: string): string {
  return `# ${id}\n\n- source: 磁盘转录（该 agent 会话已不在内存）\n\n${content}\n`;
}

/**
 * 渲染单线程转录为 markdown（user/assistant 轮次 + 状态标注）。
 * @param thread 线程条目
 * @param messages 消息列表
 * @returns 转录 markdown
 */
function renderThreadTranscript(thread: IdeHistoryThread, messages: IdeHistoryMessage[]): string {
	const header = `# ${thread.title}\n\n- id: ${thread.id}\n- created: ${new Date(thread.createdAt).toISOString()}\n- updated: ${new Date(thread.updatedAt).toISOString()}\n`;
	const body = messages
		.map((message) => {
			const statusMark = 'status' in message && typeof message.status === 'string' ? `（${message.status}）` : '';
			return `## ${message.role}${statusMark}\n\n${message.content}\n`;
		})
		.join('\n');
	return `${header}\n${body}`;
}

/**
 * history:// 协议 handler。
 */
export class IdeHistoryUrlHandler implements ProtocolHandler {
	readonly scheme = 'history';
	readonly spec: SchemeSpec = {
		backing: 'virtual',
		selectors: 'lines',
		// info 转录内容可变（会话持续增长，按 URL 重读可能不同）；无本地承载文件故不声明 linkable
		immutable: false,
	};

	/** 文档面：恒广告（会话历史恒存在） */
	promptDoc(): string | undefined {
		return HISTORY_PROMPT_DOC;
	}

	/**
	 * 解析历史资源。索引列出全部线程；单线程输出转录 markdown。
	 * @param url 已解析 URL
	 * @param _context 未用上下文（数据源已进程级绑定）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		if (!historyProvider) {
			throw new Error('history:// 历史记录提供方未注入（装配侧未接线）。');
		}
		const preferredDir = preferredArtifactsDir(context);
		const threadId = url.rawHost || url.hostname;
		// info 裸 history://：线程索引（内存快照 + 磁盘转录跨会话合并）
		if (!threadId) {
			const threads = historyProvider.listThreads();
			const currentId = historyProvider.getCurrentThreadId?.();
			const knownIds = new Set(threads.map((thread) => thread.id.toLowerCase()));
			const lines = threads.map((thread) => {
				const currentMark = thread.id === currentId ? '（当前）' : '';
				return `- history://${thread.id} — ${thread.title}${currentMark}（更新 ${new Date(thread.updatedAt).toISOString()}）`;
			});
			// info 磁盘态：内存无但磁盘有转录的 agent 也列入（跨会话枚举）
			let diskFiles: Map<string, string> | undefined;
			try {
				diskFiles = await sessionFilesFromDisk(preferredDir);
			} catch {
				diskFiles = undefined;
			}
			if (diskFiles) {
				for (const id of diskFiles.keys()) {
					if (!knownIds.has(id.toLowerCase())) {
						lines.push(`- history://${id} — ${id}（磁盘转录）`);
					}
				}
			}
			const content = `# 会话历史索引\n\n${lines.length > 0 ? lines.join('\n') : '（暂无会话）'}\n`;
			return { url: url.href, content, contentType: 'text/markdown', immutable: true };
		}
		// info 单线程转录：内存快照优先，磁盘转录兜底
		const thread = historyProvider.listThreads().find((candidate) => candidate.id === threadId);
		const messages = historyProvider.getMessages(threadId);
		if (thread && messages) {
			const content = renderThreadTranscript(thread, messages);
			return {
				url: url.href,
				content,
				contentType: 'text/markdown',
				size: Buffer.byteLength(content, 'utf-8'),
				immutable: true,
			};
		}
		const disk = await findDiskTranscript(preferredDir, threadId);
		if (!disk) {
			throw new Error(`Unknown history thread: ${threadId}。可用线程见 history:// 索引。`);
		}
		const diskContent = renderDiskTranscript(disk.id, await fs.readFile(disk.path, 'utf-8'));
		return {
			url: url.href,
			content: diskContent,
			contentType: 'text/markdown',
			size: Buffer.byteLength(diskContent, 'utf-8'),
			immutable: true,
		};
	}

	/**
	 * 线程 id 补全候选。
	 * @param _query 未用查询
	 * @param _context 未用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		if (!historyProvider) return [];
		const options = historyProvider.listThreads().map((thread) => ({ value: thread.id, description: thread.title }));
		const known = new Set(options.map((option) => option.value.toLowerCase()));
		try {
			const files = await sessionFilesFromDisk(preferredArtifactsDir(context));
			for (const id of files.keys()) {
				if (!known.has(id.toLowerCase())) {
					options.push({ value: id, description: '磁盘转录' });
				}
			}
		} catch {
			// info 磁盘不可读：仅内存候选
		}
		return options;
	}
}
