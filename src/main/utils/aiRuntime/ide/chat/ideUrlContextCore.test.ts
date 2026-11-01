import {
	buildUrlToolSession,
	isXdevApproved,
	sessionLocalProtocolOptions,
	sessionResolveContext,
	sessionWriteContext,
	xdevTierResolver,
	type IdeUrlSessionShape,
} from './ideUrlContextCore';

/** 构建测试会话形状 */
function makeSession(): IdeUrlSessionShape {
	return {
		workspaceRoot: 'D:/repo',
		threadId: 'thread-1',
		sessionFile: 'D:/repo/.yuna/threads/thread-1.json',
		signal: new AbortController().signal,
		skills: [{ name: 'alpha', filePath: 'D:/repo/.yuna/skills/alpha/SKILL.md', baseDir: 'D:/repo/.yuna/skills/alpha' }],
		rules: [{ name: 'naming', content: '# naming\nrule body', filePath: 'D:/repo/.yuna/rules/naming.mdc' }],
		attachments: [{ uri: 'attachment://1', mimeType: 'image/png', sourcePath: 'D:/img/a.png' }],
	};
}

describe('轮次上下文编译', () => {
	it('读上下文字段穿线完整', () => {
		const ctx = sessionResolveContext(makeSession());
		expect(ctx.cwd).toBe('D:/repo');
		expect(ctx.sessionId).toBe('thread-1');
		expect(ctx.sessionFile).toContain('thread-1.json');
		expect(ctx.signal).toBeInstanceOf(AbortSignal);
		expect(ctx.skills?.[0]?.name).toBe('alpha');
		expect(ctx.rules?.[0]?.name).toBe('naming');
		expect(ctx.attachments?.[0]?.uri).toBe('attachment://1');
	});

	it('设置写门字段穿线（settingsApproval/taskDepth）', () => {
		const session = makeSession();
		session.settingsApproval = true;
		session.taskDepth = 0;
		const read = sessionResolveContext(session);
		expect(read.settingsApproval).toBe(true);
		expect(read.taskDepth).toBe(0);
		const write = sessionWriteContext(session);
		expect(write.settingsApproval).toBe(true);
		expect(write.taskDepth).toBe(0);
	});

	it('写上下文：signal 与 toolCall 透传', () => {
		const session = makeSession();
		const sessionSignal = session.signal;
		const ownSignal = new AbortController().signal;
		const ctx = sessionWriteContext(session, {
			signal: ownSignal,
			toolCall: { id: 'call-9', context: { xdevApproved: true } },
		});
		// info 显式 signal 优先于会话级 signal
		expect(ctx.signal).toBe(ownSignal);
		expect(ctx.cwd).toBe('D:/repo');
		expect(ctx.toolCall?.id).toBe('call-9');
		// info 未显式 signal 时回落会话级
		const fallback = sessionWriteContext(session);
		expect(fallback.signal).toBe(sessionSignal);
	});

	it('工具会话绑定与 xdevApproved 读取', () => {
		const session = makeSession();
		const toolSession = buildUrlToolSession(session);
		expect(toolSession.threadId).toBe('thread-1');
		expect(toolSession.signal).toBe(session.signal);
		expect(isXdevApproved({ xdevApproved: true })).toBe(true);
		expect(isXdevApproved({})).toBe(false);
		expect(isXdevApproved(undefined)).toBe(false);
	});

	it('档位重解析回调透传', () => {
		const seen: string[] = [];
		const resolver = xdevTierResolver({ onXdevTierResolved: (tier) => seen.push(tier) });
		resolver?.('write');
		expect(seen).toEqual(['write']);
		expect(xdevTierResolver(undefined)).toBeUndefined();
	});

	it('只读聚焦会话源工件目录穿线到读上下文（缺省不注入）', () => {
		const session = makeSession();
		session.seanceSourceArtifactsDir = 'D:/transcripts/src-thread';
		expect(sessionResolveContext(session).seanceSourceArtifactsDir).toBe('D:/transcripts/src-thread');
		expect(sessionResolveContext(makeSession()).seanceSourceArtifactsDir).toBeUndefined();
	});

	it('local 根选项提取', () => {
		const session = makeSession();
		session.localProtocolOptions = { sessionId: 'thread-1', artifactsDir: 'D:/repo/.yuna/tmp' };
		expect(sessionLocalProtocolOptions(session)?.artifactsDir).toBe('D:/repo/.yuna/tmp');
		expect(sessionLocalProtocolOptions(makeSession())).toBeUndefined();
	});
});
