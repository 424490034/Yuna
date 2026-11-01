import { parseInternalUrl } from './ideUrlParseCore';
import { IdeOutUrlHandler, isOutRepliesActive, setOutRepliesActive } from './ideOutUrlCore';
import type { SchemeHost } from './ideUrlRouterTypes';

/** host 快照（outReplies 门禁数据源） */
function hostWith(outReplies: boolean): SchemeHost {
	return { skillUriAccess: false, ruleCount: 0, securityEnabled: false, settingsApproval: false, outReplies };
}

describe('out:// handler', () => {
	const handler = new IdeOutUrlHandler();

	afterEach(() => {
		setOutRepliesActive(false);
	});

	it('spec：device backing + none 选择器 + 不可变 + reply scope + 64KiB 上限', () => {
		expect(handler.spec.backing).toBe('device');
		expect(handler.spec.selectors).toBe('none');
		expect(handler.spec.immutable).toBe(true);
		expect(handler.spec.write?.via).toBe('handler');
		expect(handler.spec.write?.payload).toBe('verbatim');
		expect(handler.spec.write?.scope).toBe('reply');
		expect(handler.spec.write?.maxBytes).toBe(64 * 1024);
	});

	it('resolve：恒抛 write-only 错误', async () => {
		await expect(handler.resolve(parseInternalUrl('out://'))).rejects.toThrow(/write-only/);
	});

	it('promptDoc：host.outReplies 关闭不广告、开启广告（含 shell 重定向投递用法）', () => {
		expect(handler.promptDoc(hostWith(false))).toBeUndefined();
		const doc = handler.promptDoc(hostWith(true));
		expect(doc).toContain('out://');
		expect(doc).toContain('64 KiB');
		// info 文档面声明 shell 重定向投递（> out:// / >> out://，与已实现链路一致）
		expect(doc).toContain('> out://');
		expect(doc).toContain('>> out://');
		expect(doc).toContain('重定向投递');
	});

	it('write：通道关闭时 tier deny 且 write 抛关闭文案', async () => {
		const decision = handler.spec.write?.tier(parseInternalUrl('out://'), 'x', undefined);
		expect(decision).toMatchObject({ policy: 'deny' });
		setOutRepliesActive(true);
		await expect(
			handler.write(parseInternalUrl('out://'), 'hello', {}),
		).resolves.toEqual({
			content: [{ type: 'text', text: 'Shown to the user.' }],
			useless: true,
		});
	});

	it('write：子代理（taskDepth>0）拒绝', async () => {
		setOutRepliesActive(true);
		await expect(
			handler.write(parseInternalUrl('out://'), 'hello', { taskDepth: 1 }),
		).rejects.toThrow(/Subagents cannot reply/);
		expect(isOutRepliesActive()).toBe(true);
	});

	it('write：空内容拒绝', async () => {
		setOutRepliesActive(true);
		await expect(handler.write(parseInternalUrl('out://'), '   ', {})).rejects.toThrow(/non-empty/);
	});

	it('write：64 KiB 超限拒绝并给出字节数', async () => {
		setOutRepliesActive(true);
		const oversized = 'a'.repeat(64 * 1024 + 1);
		await expect(handler.write(parseInternalUrl('out://'), oversized, {})).rejects.toThrow(
			/capped at 64 KiB \(got 65537 bytes\)/,
		);
	});

	it('setOutRepliesActive：装配侧注入后 tier 放行 read', () => {
		expect(handler.spec.write?.tier(parseInternalUrl('out://'), 'x', undefined)).toMatchObject({
			policy: 'deny',
		});
		setOutRepliesActive(true);
		expect(handler.spec.write?.tier(parseInternalUrl('out://'), 'x', undefined)).toBe('read');
	});
});
