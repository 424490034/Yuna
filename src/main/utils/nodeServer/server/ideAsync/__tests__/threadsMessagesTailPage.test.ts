/**
 * threads:messages 尾部窗口分页测试（纯核心部分）：
 * - 分页请求解析识别 mode:'tail' / all / cursor / limit；
 * - 快照切片分页（head 沿游标向后）返回 nextCursor/hasMore。
 * handler 集成路径依赖 app/electron-store，核心解析与切片逻辑在此验证。
 */
import {
	decodeSessionMessageCursor,
	encodeSessionMessageCursor,
} from '../../../../aiRuntime/ide/session/sessionLoaderCore';

/** 复刻 chatRpc 内的解析逻辑（同步镜像；handler 内联使用） */
function parsePageRequest(value: unknown): { cursor?: string; limit?: number; mode?: 'head' | 'tail'; all?: boolean } | null {
	if (typeof value !== 'object' || value === null) return null;
	const candidate = value as { cursor?: unknown; limit?: unknown; mode?: unknown; all?: unknown };
	const hasCursor = typeof candidate.cursor === 'string' && candidate.cursor.length > 0;
	const hasLimit = typeof candidate.limit === 'number' && Number.isFinite(candidate.limit);
	const hasMode = candidate.mode === 'head' || candidate.mode === 'tail';
	const hasAll = candidate.all === true;
	if (!hasCursor && !hasLimit && !hasMode && !hasAll) return null;
	return {
		...(hasCursor ? { cursor: candidate.cursor as string } : {}),
		...(hasLimit ? { limit: candidate.limit as number } : {}),
		...(hasMode ? { mode: candidate.mode as 'head' | 'tail' } : {}),
		...(hasAll ? { all: true } : {}),
	};
}

describe('threads:messages 分页请求解析', () => {
	it('识别 tail 首屏请求', () => {
		const parsed = parsePageRequest({ mode: 'tail', limit: 60 });
		expect(parsed).toEqual({ mode: 'tail', limit: 60 });
	});
	it('识别 head + cursor 翻页请求', () => {
		const parsed = parsePageRequest({ mode: 'head', cursor: 'c1', limit: 60 });
		expect(parsed).toEqual({ mode: 'head', cursor: 'c1', limit: 60 });
	});
	it('识别 all 全量请求', () => {
		const parsed = parsePageRequest({ all: true });
		expect(parsed).toEqual({ all: true });
	});
	it('空对象与无参返回 null（保持旧全量）', () => {
		expect(parsePageRequest({})).toBeNull();
		expect(parsePageRequest(undefined)).toBeNull();
		expect(parsePageRequest('x')).toBeNull();
	});
});

describe('快照切片分页游标语义', () => {
	/** 构造 250 条消息 */
	const messages = Array.from({ length: 250 }, (_, i) => ({ id: `m${i}` }));

	it('head 沿游标向后取一页并给出下一游标', () => {
		const cursor = encodeSessionMessageCursor({ id: 'm59', index: 60 });
		const decoded = decodeSessionMessageCursor(cursor);
		const matched = messages.findIndex((m) => m.id === decoded.id);
		const start = matched >= 0 ? matched + 1 : decoded.index;
		const page = messages.slice(start, start + 60);
		expect(page[0]?.id).toBe('m60');
		expect(page[page.length - 1]?.id).toBe('m119');
		expect(start + page.length).toBeLessThan(messages.length);
	});
	it('尾部窗口：start = max(0, len - limit)', () => {
		const limit = 60;
		const start = Math.max(0, messages.length - limit);
		const window = messages.slice(start);
		expect(window).toHaveLength(60);
		expect(window[0]?.id).toBe('m190');
		expect(start).toBeGreaterThan(0);
	});
	it('游标编码可解码回原值', () => {
		const cursor = encodeSessionMessageCursor({ id: 'm10', index: 11 });
		const decoded = decodeSessionMessageCursor(cursor);
		expect(decoded.id).toBe('m10');
		expect(decoded.index).toBe(11);
	});
});