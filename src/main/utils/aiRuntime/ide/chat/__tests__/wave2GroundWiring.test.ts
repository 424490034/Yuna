/**
 * @jest-environment node
 */
// info 波次2 主进程整合接线测试（B 子代理 scheme 文档 / C xdev 时序与注入缝 /
// D forge 缓存失效 / E 技能重发现能力 / F conflict 清理 / A 注入缝装配）。
// info ideChatService 与 chatRpc 顶层依赖无法在 jest 直接加载，接线断言走源码契约（既有范式）
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');
// info chatRpc 源码（会话结束清理接线数据源）
const chatRpcSource = readFileSync(
	join(__dirname, '..', '..', '..', '..', 'nodeServer', 'server', 'ideAsync', 'chatRpc.ts'),
	'utf8',
);

/** 取源码中 anchor 首次出现的下标（缺失时断言失败便于定位） */
function indexOfOrThrow(source: string, anchor: string): number {
	const index = source.indexOf(anchor);
	expect(index).toBeGreaterThanOrEqual(0);
	return index;
}

describe('B：子代理 system 注入 scheme 文档段', () => {
	it('子代理 system 以 subSchemeDocsSection 并入（子代理不可回复 → out:// 不广告）', () => {
		const idx = indexOfOrThrow(chatServiceSource, 'const subSchemeDocsSection = buildAlwaysOnSchemeDocsSection(');
		const block = chatServiceSource.slice(idx, idx + 560);
		expect(block).toContain('hasInteractiveUi: false');
		expect(block).toContain('isSubagent: true');
		expect(block).toContain("'read_file' in subToolSet || 'read' in subToolSet");
		expect(block).toContain('{ skills: getProcessSkills(), rules: getProcessRules() }');
		// info 文档段依赖协议路由注册表就绪（幂等）
		expect(chatServiceSource.slice(idx - 400, idx)).toContain('ensureRouterRegistered();');
		// info 并入 subSystem 数组（filter(Boolean) 后随 system 下发）
		const arrayIdx = indexOfOrThrow(chatServiceSource, 'const subSystem = [');
		expect(chatServiceSource.slice(arrayIdx, arrayIdx + 2600)).toContain('subSchemeDocsSection,');
	});
});

describe('C：xdev 时序与注入缝', () => {
	it('权限门在 toSessionXdevState 快照之前装配（旧的晚赋值形态已移除）', () => {
		const gateIdx = indexOfOrThrow(chatServiceSource, 'applyXdevPermissionGate(');
		const snapshotIdx = indexOfOrThrow(chatServiceSource, 'toSessionXdevState(xdevRuntime, threadId)');
		expect(gateIdx).toBeGreaterThan(0);
		expect(gateIdx).toBeLessThan(snapshotIdx);
		// info 旧时序缺陷：快照之后才写 decorateExecution（门进不了会话形状）
		expect(chatServiceSource).not.toContain('xdevRuntime.state.decorateExecution = createXdevPermissionGate');
		// info 门工厂仍由 createXdevPermissionGate 产出，经 applyXdevPermissionGate 落 runtime
		expect(chatServiceSource.slice(gateIdx - 600, gateIdx + 600)).toContain('createXdevPermissionGate({');
	});

	it('setActiveToolNameResolver 每轮 build 前注册，回填 plan.topTools 名单', () => {
		const registerIdx = indexOfOrThrow(chatServiceSource, 'setActiveToolNameResolver(resolveSessionTopToolNames)');
		const buildIdx = indexOfOrThrow(chatServiceSource, 'buildIdeXdevRuntime(set, {');
		expect(registerIdx).toBeLessThan(buildIdx);
		expect(chatServiceSource).toContain(
			'sessionTopToolNames.set(threadId, new Set(Object.keys(xdevPlan?.topTools ?? {})))',
		);
		expect(chatServiceSource).toContain('function resolveSessionTopToolNames(threadId?: string)');
	});

	it('setReadOnlyHintResolver 进程级一次接 IDE 只读工具名单', () => {
		const idx = indexOfOrThrow(chatServiceSource, 'setReadOnlyHintResolver((toolName)');
		const block = chatServiceSource.slice(idx, idx + 220);
		expect(block).toContain('READ_ONLY_IDE_TOOLS.has(toolName)');
		// info 注册点紧随名单定义（模块加载一次）
		expect(idx).toBeGreaterThan(chatServiceSource.indexOf('const READ_ONLY_IDE_TOOLS = new Set<string>(['));
	});
});

describe('D：run_command 成功后 forge 缓存失效', () => {
	it('close 事件 exit 0 分支调用 invalidateForgeCacheForBashResult，失败路径不调', () => {
		const closeIdx = indexOfOrThrow(chatServiceSource, "child.on('close', (code) => {");
		const invalidateIdx = chatServiceSource.indexOf('invalidateForgeCacheForBashResult(', closeIdx);
		expect(invalidateIdx).toBeGreaterThan(closeIdx);
		// info 仅成功（exit 0）分支触发失效；超时/中止/非零退出不进该分支
		expect(chatServiceSource.slice(closeIdx, invalidateIdx)).toContain('if (!forcedFailure && code === 0) {');
		// info 非零退出仍按失败语义渲染（失效分支之外）
		const handlerEnd = chatServiceSource.indexOf('});', invalidateIdx);
		expect(chatServiceSource.slice(invalidateIdx, handlerEnd)).toContain('isFailed');
	});
});

describe('E：技能重发能力注入与碰撞命名空间', () => {
	it('recollectAssemblySkills 邻近注入 setSkillRediscoveryCapabilities 三能力', () => {
		const recollectIdx = indexOfOrThrow(chatServiceSource, 'async function recollectAssemblySkills(');
		const capsIdx = indexOfOrThrow(chatServiceSource, 'setSkillRediscoveryCapabilities({');
		expect(capsIdx).toBeGreaterThan(recollectIdx);
		const block = chatServiceSource.slice(capsIdx, capsIdx + 700);
		expect(block).toContain('replaceSkills: (metas) => setProcessSkills(metas)');
		expect(block).toContain('invalidatePluginRuntimeCache()');
		expect(block).toContain('inheritedSkillsCache = null');
		expect(block).toContain('syncProcessSkillsBase(await recollectAssemblySkills(workspaceRoot))');
	});

	it('装配 syncProcessSkills 统一做碰撞命名空间分配并回写进程注册', () => {
		const idx = indexOfOrThrow(chatServiceSource, 'function syncProcessSkills(');
		const block = chatServiceSource.slice(idx, idx + 460);
		expect(block).toContain('assignSkillNamespaces(syncProcessSkillsBase(skills))');
		expect(block).toContain('setProcessSkills(metas)');
		// info 装配点与重发现钩子都消费该包装（寻址键口径一致）
		expect(chatServiceSource).toContain('syncProcessSkills(skillSnapshot.registrySkills);');
		expect(chatServiceSource).toContain('mergeInstalledSkillLikes(assembled)');
		expect(chatServiceSource).toContain(
			'setSkillRediscoveryHook(async () => syncProcessSkills(await recollectAssemblySkills(workspaceRoot)));',
		);
	});
});

describe('A：out:// 回复注入缝装配（ideChatService）', () => {
	it('回合入口登记注入器，finally 按引用注销（形态对标既有 delta 文本事件）', () => {
		const registerIdx = indexOfOrThrow(chatServiceSource, 'setOutReplyInjector(threadId, outReplyInjector);');
		const block = chatServiceSource.slice(registerIdx - 700, registerIdx);
		expect(block).toContain('const outReplyInjector = (reply: string): void => {');
		expect(block).toContain("type: 'delta'");
		expect(block).toContain('textAcc.text');
		expect(block).toContain('turnBuilder.appendText');
		// info 注册点紧邻回合 try（finally 与之配对注销）
		expect(chatServiceSource.slice(registerIdx, registerIdx + 240)).toContain('try {');
		// info 注销按引用比对，回退重跑轮的在途注册不被上一轮 finally 误摘
		expect(chatServiceSource).toContain('releaseOutReplyInjector(threadId, outReplyInjector);');
	});

	it('run_command 的 out:// 回复走 createOutReplyDeliverer 注入缝', () => {
		const idx = indexOfOrThrow(chatServiceSource, 'onReply: createOutReplyDeliverer(');
		const block = chatServiceSource.slice(idx, idx + 260);
		expect(block).toContain('deliverOutReply(threadId, text)');
	});

	it('finalize 后不再重复回显已注入转录的回复（无注入器时兜底回显）', () => {
		const idx = indexOfOrThrow(chatServiceSource, 'const echoedReplies = hasOutReplyInjector(threadId) ? [] :');
		expect(idx).toBeGreaterThan(0);
		expect(chatServiceSource.slice(idx, idx + 200)).toContain('finalized.replies');
		expect(chatServiceSource.slice(idx - 200, idx)).toContain('urlShellSession.finalize(');
	});
});

describe('C4 + F：会话结束清理（chatRpc threads:delete）', () => {
	it('threads:delete 调用 onIdeThreadEnded（xdev 运行时/注入缝/顶层工具名/conflict 分桶）', () => {
		const deleteIdx = indexOfOrThrow(chatRpcSource, "case 'threads:delete':");
		const callIdx = chatRpcSource.indexOf('onIdeThreadEnded(threadId)', deleteIdx);
		expect(callIdx).toBeGreaterThan(deleteIdx);
		// info 同一 case 分支内（下一个 case 之前）
		const nextCaseIdx = chatRpcSource.indexOf('case ', callIdx);
		expect(nextCaseIdx).toBeGreaterThan(callIdx);
	});

	it('onIdeThreadEnded 一并回收 xdev 线程状态与 conflict 历史分桶', () => {
		const idx = indexOfOrThrow(chatServiceSource, 'export function onIdeThreadEnded(threadId: string): void {');
		// info 窗口覆盖函数体全长（上游加入 workpool 回收后函数变长，固定窗口会漏掉尾部清理调用）
		const block = chatServiceSource.slice(idx, idx + 760);
		expect(block).toContain('setOutReplyInjector(threadId, undefined)');
		expect(block).toContain('sessionTopToolNames.delete(threadId)');
		expect(block).toContain('forgetThreadCompactionProgress(threadId)');
		expect(block).toContain('onThreadEnded(threadId)');
		expect(block).toContain('disposeToolConversationThread(threadId)');
	});

	it('发送前与轮内预闸均走一次性消费判定（上轮未降仅抑制一轮）', () => {
		const matches = chatServiceSource.match(/evaluateThresholdCompactionGateAndConsume\(/g) ?? [];
		expect(matches.length).toBe(2);
		expect(chatServiceSource).toContain('consumeCompactionTokensAfter(threadId)');
	});

	it('压缩残余写入统一使用 usage 锚定估算口径', () => {
		expect(chatServiceSource).toContain(
			'const residualTokensAfterSendCompaction = estimateHistoryTokensAnchored(',
		);
		expect(chatServiceSource).toContain(
			'const residualTokensAfterMidTurnCompaction = estimateHistoryTokensAnchored(',
		);
	});
});
