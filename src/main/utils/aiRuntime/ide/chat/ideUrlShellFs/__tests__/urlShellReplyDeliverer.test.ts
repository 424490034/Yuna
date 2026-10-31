/**
 * @jest-environment node
 */
// info out:// 回复链路：投递回调工厂 + 句柄 API 的 EFBIG/空白/中止语义
import { createUrlShellFixture, type UrlShellFixture } from './helpers/urlShellFixture';
import { createOutReplyDeliverer } from '../urlShellReplySinkCore';

describe('命令通道 URL 文件系统：out:// 投递工厂与句柄语义', () => {
	let fixture: UrlShellFixture;

	beforeEach(async () => {
		fixture = await createUrlShellFixture();
	});

	afterEach(async () => {
		await fixture.dispose();
	});

	it('工厂：非空白文本原样转发给真实投递函数', () => {
		const delivered: string[] = [];
		const deliver = createOutReplyDeliverer((text) => void delivered.push(text));
		deliver('progress: 50%');
		expect(delivered).toEqual(['progress: 50%']);
	});

	it('工厂：空白与空串防御性拦截（不触达真实投递）', () => {
		const delivered: string[] = [];
		const deliver = createOutReplyDeliverer((text) => void delivered.push(text));
		deliver('');
		deliver('   \n');
		expect(delivered).toEqual([]);
	});

	it('工厂：注入会话后句柄写入经真实投递出口送达', async () => {
		const delivered: string[] = [];
		const session = fixture.makeSession({
			onReply: createOutReplyDeliverer((text) => void delivered.push(text)),
		});
		const handle = await session.openReply('out://');
		session.writeReply(handle, 'mid-turn via factory\n');
		expect(await session.closeReply(handle)).toBe(true);
		expect(delivered).toEqual(['mid-turn via factory\n']);
		await session.dispose();
	});

	it('中止语义：轮次信号已中止时 closeReply 不投递', async () => {
		const delivered: string[] = [];
		const controller = new AbortController();
		controller.abort();
		const session = fixture.makeSession({
			context: { ...fixture.baseContext, signal: controller.signal },
			onReply: createOutReplyDeliverer((text) => void delivered.push(text)),
		});
		const handle = await session.openReply('out://');
		session.writeReply(handle, 'should not deliver\n');
		expect(await session.closeReply(handle)).toBe(false);
		expect(delivered).toEqual([]);
		await session.dispose();
	});
});
