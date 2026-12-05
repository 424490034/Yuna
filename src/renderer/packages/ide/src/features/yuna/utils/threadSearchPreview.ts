/** 会话历史搜索片段高亮：纯函数，供列表行与测试复用 */

/** 单段高亮片段 */
export interface ThreadSearchSegment {
	/** 片段起始字符下标 */
	start: number;
	/** 片段文本 */
	text: string;
	/** 是否为查询命中 */
	match: boolean;
}

/** 预览内容来源 */
export type ThreadSearchPreviewKind = 'snippet' | 'title' | 'subtitle' | 'titleFallback';

/** 搜索预览结果 */
export interface ThreadSearchPreview {
	/** 展示文本（已做空白归一） */
	text: string;
	/** 高亮分段 */
	segments: ThreadSearchSegment[];
	/** 内容来源：命中片段 / 标题命中 / 首条回退 / 标题兜底 */
	kind: ThreadSearchPreviewKind;
	/** 文本中是否存在命中 */
	hasMatch: boolean;
}

/** 预览构造入参 */
export interface ThreadSearchPreviewInput {
	/** 当前搜索词 */
	query: string;
	/** 后端返回的正文命中片段 */
	snippet?: string | null;
	/** 列表行现有副标题（通常为末条/首条消息摘要） */
	subtitle?: string | null;
	/** 会话标题 */
	title?: string | null;
}

/** 把换行与连续空白压成单空格，避免命中片段出现空白行 */
function collapseWhitespace(value: string): string {
	return value.replace(/\s+/g, ' ').trim();
}

/** 查询分词：按空白切分、去重并按长度降序，保证长词优先匹配 */
export function tokenizeThreadSearchQuery(query: string): string[] {
	/** 已收录分词（大小写不敏感去重） */
	const seen = new Set<string>();
	/** 去重后的分词列表 */
	const tokens: string[] = [];
	for (const raw of query.split(/\s+/)) {
		/** 当前分词 */
		const token = raw.trim();
		if (!token) {
			continue;
		}
		/** 去重键 */
		const key = token.toLowerCase();
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		tokens.push(token);
	}
	return tokens.sort((a, b) => b.length - a.length);
}

/** 按查询分词切分文本为安全高亮片段（字面量比较，不构造正则/HTML） */
export function buildThreadSearchSegments(text: string, query: string): ThreadSearchSegment[] {
	if (!text) {
		return [];
	}
	/** 小写分词序列（已按长度降序，避免短词抢占长词） */
	const lowerTokens = tokenizeThreadSearchQuery(query).map((token) => token.toLowerCase());
	if (lowerTokens.length === 0) {
		return [{ start: 0, text, match: false }];
	}
	/** 输出片段 */
	const segments: ThreadSearchSegment[] = [];
	/** 扫描游标 */
	let cursor = 0;
	/** 当前未命中片段的起点 */
	let plainStart = 0;
	/** 提交游标之前的未命中片段 */
	const flushPlain = (end: number): void => {
		if (end > plainStart) {
			segments.push({ start: plainStart, text: text.slice(plainStart, end), match: false });
		}
	};
	while (cursor < text.length) {
		/** 当前位置命中的分词长度（0 表示未命中） */
		let matchedLength = 0;
		for (const token of lowerTokens) {
			if (!token || cursor + token.length > text.length) {
				continue;
			}
			// info 逐字切片做大小写不敏感的字面量比较，特殊字符不会进入正则
			if (text.slice(cursor, cursor + token.length).toLowerCase() === token) {
				matchedLength = token.length;
				break;
			}
		}
		if (matchedLength > 0) {
			flushPlain(cursor);
			segments.push({ start: cursor, text: text.slice(cursor, cursor + matchedLength), match: true });
			cursor += matchedLength;
			plainStart = cursor;
		} else {
			cursor += 1;
		}
	}
	flushPlain(text.length);
	return segments;
}

/** 判断文本是否包含查询分词 */
function hasThreadSearchMatch(text: string, query: string): boolean {
	return buildThreadSearchSegments(text, query).some((segment) => segment.match);
}

/**
 * 生成搜索预览：
 * 正文命中片段优先；无片段时优先显示标题命中；再回退首条摘要，最后回退标题。
 * 空查询或全部候选为空时返回 null，由调用方跳过整行渲染，避免空白行。
 */
export function buildThreadSearchPreview(input: ThreadSearchPreviewInput): ThreadSearchPreview | null {
	/** 归一化后的查询 */
	const query = input.query.trim();
	if (!query) {
		return null;
	}
	/** 命中片段文本 */
	const snippetText = collapseWhitespace(input.snippet ?? '');
	/** 标题文本 */
	const titleText = collapseWhitespace(input.title ?? '');
	/** 首条摘要文本 */
	const subtitleText = collapseWhitespace(input.subtitle ?? '');
	// info 标题命中比首条摘要更贴近用户查询意图，故排在其前
	const candidates: Array<{ kind: ThreadSearchPreviewKind; text: string }> = [];
	if (snippetText) {
		candidates.push({ kind: 'snippet', text: snippetText });
	}
	if (titleText && hasThreadSearchMatch(titleText, query)) {
		candidates.push({ kind: 'title', text: titleText });
	}
	if (subtitleText) {
		candidates.push({ kind: 'subtitle', text: subtitleText });
	}
	if (titleText) {
		candidates.push({ kind: 'titleFallback', text: titleText });
	}
	/** 最终选中的候选 */
	const picked = candidates[0];
	if (!picked) {
		return null;
	}
	/** 选中文本的高亮分段 */
	const segments = buildThreadSearchSegments(picked.text, query);
	return {
		text: picked.text,
		segments,
		kind: picked.kind,
		hasMatch: segments.some((segment) => segment.match),
	};
}

/** 线程行搜索预览：从会话行字段取素材，空搜索词返回 null 以保持原渲染 */
export function buildThreadRowSearchPreview(
	query: string,
	thread: { title: string; subtitleFallback?: string; searchSnippet?: string },
): ThreadSearchPreview | null {
	/** 归一化后的查询 */
	const trimmed = query.trim();
	if (!trimmed) {
		return null;
	}
	return buildThreadSearchPreview({
		query: trimmed,
		snippet: thread.searchSnippet,
		subtitle: thread.subtitleFallback,
		title: thread.title,
	});
}
