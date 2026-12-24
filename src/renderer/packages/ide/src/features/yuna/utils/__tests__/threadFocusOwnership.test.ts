/**
 * 多窗口焦点归属裁决测试。
 *
 * 背景：同一工作区被多个窗口共享时，服务端在本窗口焦点失效瞬间会回退「工作区首个会话」，
 * 该会话常是另一窗口刚活跃的那一个。渲染层若直接采纳，本窗口焦点即被改到别人的会话上，
 * 后续发送的消息落入该会话（用户视角为「在 A 会话输入，消息发往 B 会话」）。
 */
import { resolveEffectiveCurrentId } from '../../../../../../agent-chat/src/utils/threadFocusOwnership';

describe('resolveEffectiveCurrentId', () => {
	const rows = [{ id: 'thread-a' }, { id: 'thread-b' }];

	it('本地焦点有效时保留本地，不被服务端回退值夺权', () => {
		expect(resolveEffectiveCurrentId('thread-b', 'thread-a', rows)).toBe('thread-b');
	});

	it('本地与服务端一致时保持一致', () => {
		expect(resolveEffectiveCurrentId('thread-a', 'thread-a', rows)).toBe('thread-a');
	});

	it('本地为空时采纳服务端登记的焦点', () => {
		expect(resolveEffectiveCurrentId(null, 'thread-a', rows)).toBe('thread-a');
	});

	it('本地与服务端均为空时返回空（不代选会话）', () => {
		expect(resolveEffectiveCurrentId(null, null, rows)).toBeNull();
	});

	it('服务端代选值在本地已有焦点时不生效（跨窗口串台防线）', () => {
		expect(resolveEffectiveCurrentId('thread-b', 'thread-a', rows)).not.toBe('thread-a');
	});

	it('本地焦点已被删除时回落服务端值', () => {
		expect(resolveEffectiveCurrentId('thread-deleted', 'thread-a', rows)).toBe('thread-a');
	});

	it('本地与服务端焦点均已失效时返回空', () => {
		expect(resolveEffectiveCurrentId('thread-deleted', 'thread-also-deleted', rows)).toBeNull();
	});

	it('列表为空时返回空', () => {
		expect(resolveEffectiveCurrentId('thread-a', 'thread-a', [])).toBeNull();
	});
});
