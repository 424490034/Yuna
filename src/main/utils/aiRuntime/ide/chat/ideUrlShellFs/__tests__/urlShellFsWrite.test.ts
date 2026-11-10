/**
 * @jest-environment node
 */
// info 命令通道 URL 文件系统：写路径端到端（重定向、门禁审批缝、out:// 投递、EFBIG、sandbox 建根）
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeUrlRouter } from '../../ideUrlRouterCore';
import { IdeLocalUrlHandler } from '../../ideLocalUrlCore';
import type { ResolveContext } from '../../ideUrlRouterTypes';
import { createUrlShellFixture, type UrlShellFixture } from './helpers/urlShellFixture';
import { IdeUrlShellFsSession } from '../urlShellFsCore';
import { UrlFsError, type UrlShellApprovalRequest } from '../types';

/** 去除 shell 路径外层引号（改写器按平台对含反斜杠/空格的路径加引号） */
function unquoteShellOperand(value: string): string {
	const trimmed = value.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"')) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'"))
	) {
		return trimmed.slice(1, -1);
	}
	return trimmed;
}

/** 从改写后命令中取出重定向目标操作数（断言用） */
function redirectTargetOf(command: string): string {
	const parts = command.trim().split(/\s+/);
	return unquoteShellOperand(parts[parts.length - 1] ?? '');
}

describe('命令通道 URL 文件系统：写路径', () => {
	let fixture: UrlShellFixture;

	beforeEach(async () => {
		fixture = await createUrlShellFixture();
	});

	afterEach(async () => {
		await fixture.dispose();
	});

	it('重定向写 > local://：目标为根内真实路径，模拟 shell 写入即落盘', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('echo hi > local://scratch/out.txt');
		expect(prepared.rewritten).toBe(true);
		const target = redirectTargetOf(prepared.command);
		expect(target).toBe(path.join(fixture.localRoot, 'scratch', 'out.txt'));
		// info 真实 shell 的行为等价模拟：对该路径写入即最终落盘结果
		await fs.mkdir(path.dirname(target), { recursive: true });
		await fs.writeFile(target, 'hi\n', 'utf8');
		expect(await fs.readFile(target, 'utf8')).toBe('hi\n');
		await session.dispose();
	});

	it('追加 >> 与截断 > 落到同一真实目标（追加语义由真实 shell 执行）', async () => {
		const session = fixture.makeSession();
		const append = await session.prepareCommand('echo more >> local://append.txt');
		const trunc = await session.prepareCommand('echo hi > local://append.txt');
		expect(redirectTargetOf(append.command)).toBe(redirectTargetOf(trunc.command));
		const target = redirectTargetOf(append.command);
		await fs.writeFile(target, 'first\n', 'utf8');
		await fs.appendFile(target, 'more\n', 'utf8');
		expect(await fs.readFile(target, 'utf8')).toBe('first\nmore\n');
		await session.dispose();
	});

	it('重定向读 < local://：目标为真实文件路径', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('sort < local://hello.txt');
		expect(redirectTargetOf(prepared.command)).toBe(path.join(fixture.localRoot, 'hello.txt'));
		await session.dispose();
	});

	it('写档位超限未注入审批缝：EACCES（fail-closed）', async () => {
		const session = fixture.makeSession();
		await expect(session.prepareCommand('echo x > shx://f.txt')).rejects.toThrow(UrlFsError);
		await expect(session.prepareCommand('echo x > shx://f.txt')).rejects.toThrow(/writes need exec approval/);
		await session.dispose();
	});

	it('审批缝：批准后放行并产出真实写路径，拒绝仍 EACCES', async () => {
		const calls: Array<{ decision: UrlShellApprovalRequest; policyKey: string; url: string }> = [];
		const approved = fixture.makeSession({
			requestApproval: async (decision, policyKey, url) => {
				calls.push({ decision, policyKey, url });
				return decision.tier === 'exec';
			},
		});
		const prepared = await approved.prepareCommand('echo x > shx://f.txt');
		expect(calls).toHaveLength(1);
		expect(calls[0].decision.tier).toBe('exec');
		expect(calls[0].policyKey).toBe('shx');
		expect(calls[0].url).toBe('shx://f.txt');
		expect(redirectTargetOf(prepared.command)).toBe(path.join(fixture.localRoot, 'f.txt'));
		await approved.dispose();
		const rejected = fixture.makeSession({ requestApproval: async () => false });
		await expect(rejected.prepareCommand('echo x > shx://f.txt')).rejects.toThrow(
			/writes need exec approval/,
		);
		await rejected.dispose();
	});

	it('写决策 deny：EROFS 且不触发审批缝', async () => {
		const requestApproval = jest.fn(async () => true);
		const session = fixture.makeSession({ requestApproval });
		await expect(session.prepareCommand('echo x > shd://f.txt')).rejects.toThrow(/closed to shell writes/);
		expect(requestApproval).not.toHaveBeenCalled();
		await session.dispose();
	});

	it('handler 自有写通道的 scheme：shell 写拒绝（经写工具）', async () => {
		const session = fixture.makeSession();
		await expect(session.prepareCommand('echo x > hwh://act')).rejects.toThrow(
			/written through the write tool, not the shell/,
		);
		await session.dispose();
	});

	it('虚拟只读资源写拒绝：EROFS is read-only', async () => {
		const session = fixture.makeSession();
		await expect(session.prepareCommand('echo x > vmd://guide/new.md')).rejects.toThrow(/is read-only/);
		await session.dispose();
	});

	it('out://：改写到槽文件，执行后 finalize 投递给回复通道并清理临时目录', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('echo Hello > out://');
		expect(prepared.replySinks).toHaveLength(1);
		expect(prepared.tempDir).not.toBeNull();
		const sinkPath = prepared.replySinks[0].tempPath;
		// info 真实 shell 会写入该槽文件；此处按同语义落字节
		await fs.writeFile(sinkPath, 'Hello reply\n', 'utf8');
		const result = await session.finalize(prepared);
		expect(result.replies).toEqual(['Hello reply\n']);
		expect(result.notices).toEqual([]);
		expect(fixture.replies.texts).toEqual(['Hello reply\n']);
		// info 临时目录随 finalize 清理
		await expect(fs.stat(prepared.tempDir as string)).rejects.toThrow();
		await session.dispose();
	});

	it('out://：空白内容与轮次取消都不投递', async () => {
		const blank = fixture.makeSession();
		const blankPrepared = await blank.prepareCommand('echo "" > out://');
		await fs.writeFile(blankPrepared.replySinks[0].tempPath, '   \n', 'utf8');
		const blankResult = await blank.finalize(blankPrepared);
		expect(blankResult.replies).toEqual([]);
		await blank.dispose();

		const cancelled = fixture.makeSession();
		const cancelledPrepared = await cancelled.prepareCommand('echo bye > out://');
		await fs.writeFile(cancelledPrepared.replySinks[0].tempPath, 'bye\n', 'utf8');
		const cancelledResult = await cancelled.finalize(cancelledPrepared, { cancelled: true });
		expect(cancelledResult.replies).toEqual([]);
		expect(fixture.replies.texts).toEqual([]);
		await expect(fs.stat(cancelledPrepared.tempDir as string)).rejects.toThrow();
		await cancelled.dispose();
	});

	it('out://：超过 64 KiB 触发 EFBIG 提示并整段丢弃', async () => {
		const session = fixture.makeSession();
		const prepared = await session.prepareCommand('cat big.txt > out://');
		await fs.writeFile(prepared.replySinks[0].tempPath, 'x'.repeat(64 * 1024 + 1), 'utf8');
		const result = await session.finalize(prepared);
		expect(result.replies).toEqual([]);
		expect(result.notices.join('\n')).toMatch(/EFBIG/);
		expect(fixture.replies.texts).toEqual([]);
		await session.dispose();
	});

	it('out://：未注入回复回调时写拒绝 EROFS', async () => {
		const session = fixture.makeSession({ onReply: undefined });
		await expect(session.prepareCommand('echo hi > out://')).rejects.toThrow(/foreground command/);
		await session.dispose();
	});

	it('回复句柄 API：只追加、超限 EFBIG 投递丢弃、close 投递成功', async () => {
		const session = fixture.makeSession();
		const handle = await session.openReply('out://');
		session.writeReply(handle, 'via handle\n');
		expect(await session.closeReply(handle)).toBe(true);
		expect(fixture.replies.texts).toContain('via handle\n');
		// info 超限：写入即报 EFBIG，close 不投递
		const overflow = await session.openReply('out://');
		expect(() => session.writeReply(overflow, 'x'.repeat(64 * 1024 + 1))).toThrow(/capped at/);
		try {
			session.writeReply(overflow, 'more');
		} catch (error) {
			expect((error as UrlFsError).code).toBe('EFBIG');
		}
		expect(await session.closeReply(overflow)).toBe(false);
		// info 非 reply URL 开句柄拒绝
		await expect(session.openReply('local://hello.txt')).rejects.toThrow(/Not a reply URL/);
		await session.dispose();
	});

	it('sandbox 根自动建根：写 local:// 时不存在的根被创建', async () => {
		const sandboxRoot = path.join(os.tmpdir(), `yuna-sbx-${Date.now().toString(36)}`);
		const router = new IdeUrlRouter();
		router.register(new IdeLocalUrlHandler());
		const context: ResolveContext = { localProtocolOptions: { sessionId: 'sbx', overrideRoot: sandboxRoot } };
		const session = new IdeUrlShellFsSession({
			context,
			tier: 'write',
			router,
			shellFamily: process.platform === 'win32' ? 'cmd' : 'posix',
		});
		try {
			await expect(fs.stat(sandboxRoot)).rejects.toThrow();
			const prepared = await session.prepareCommand('echo seed > local://new.txt');
			expect((await fs.stat(sandboxRoot)).isDirectory()).toBe(true);
			expect(redirectTargetOf(prepared.command)).toBe(path.join(sandboxRoot, 'new.txt'));
		} finally {
			await session.dispose();
			await fs.rm(sandboxRoot, { recursive: true, force: true });
		}
	});
});
