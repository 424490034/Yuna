/**
 * @jest-environment node
 */
// info 四工具外移接线测试：只读形态设备传输补位、debug/lsp 参数化档位、
// info 只读门 device 档开口、plan 提示词设备发现口径。
// info ideChatService 与 ideTeamOrchestrator 顶层依赖无法在 jest 直接加载，
// info 接线断言走源码契约（既有范式）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');
// info 团队编排器源码（专家/规划工具面接线数据源）
const teamSource = readFileSync(
	join(__dirname, '..', '..', 'team', 'ideTeamOrchestrator.ts'),
	'utf8',
);
// info URL 分流源码（只读 scope 门数据源）
const dispatchSource = readFileSync(join(__dirname, '..', 'ideUrlDispatch.ts'), 'utf8');
// info plan 模式提示词目录（目录覆盖优先于代码 fallback）
const planPromptSource = readFileSync(
	join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'resources', 'builtin-prompts', 'mode', 'plan.md'),
	'utf8',
);

/** 取源码中 anchor 首次出现的下标（缺失时断言失败便于定位） */
function indexOfOrThrow(source: string, anchor: string): number {
	const index = source.indexOf(anchor);
	expect(index).toBeGreaterThanOrEqual(0);
	return index;
}

describe('A：只读形态设备传输位补合成', () => {
	it('主轮只读剥离在策略收敛之后补 device-only write（顺序收口）', () => {
		const captureIdx = indexOfOrThrow(
			chatServiceSource,
			"const hadWriteTransport = 'write' in (tools as Record<string, unknown>);",
		);
		const stripIdx = indexOfOrThrow(chatServiceSource, 'if (options.mode === \'plan\' || isModeWithoutMcpTools(options.mode)) {');
		const policyIdx = indexOfOrThrow(chatServiceSource, 'applyIdeAgentToolPolicy(tools as Record<string, unknown>, agentProfile);');
		const injectIdx = indexOfOrThrow(
			chatServiceSource,
			'ensureDeviceOnlyWriteTransport(tools as Record<string, unknown>, {',
		);
		const gateIdx = indexOfOrThrow(chatServiceSource, 'const turnTools = applyHeadlessToolGate(');
		// info 存量判定先于剥离；补合成必须晚于策略收敛（收敛移除的 write 一并补回）
		expect(captureIdx).toBeLessThan(stripIdx);
		expect(stripIdx).toBeLessThan(policyIdx);
		expect(policyIdx).toBeLessThan(injectIdx);
		// info 补合成分层在无头工具门之前（门只包装、不剔除）
		expect(injectIdx).toBeLessThan(gateIdx);
	});

	it('seance 与 explore 白名单收敛后各补一次 device-only write', () => {
		const seanceIdx = indexOfOrThrow(
			chatServiceSource,
			'filterToolsForSeance(Object.keys(subToolSet))',
		);
		const firstInject = indexOfOrThrow(
			chatServiceSource,
			'ensureDeviceOnlyWriteTransport(subToolSet, { workspaceRoot, threadId });',
		);
		const exploreIdx = indexOfOrThrow(
			chatServiceSource,
			'filterToolsForProfile(Object.keys(subToolSet), \'explore\')',
		);
		const secondInject = chatServiceSource.indexOf(
			'ensureDeviceOnlyWriteTransport(subToolSet, { workspaceRoot, threadId });',
			firstInject + 1,
		);
		// info seance 收敛先于其补位；explore 收敛先于其补位
		expect(seanceIdx).toBeLessThan(firstInject);
		expect(firstInject).toBeLessThan(exploreIdx);
		expect(secondInject).toBeGreaterThan(exploreIdx);
		// info 合成形态真源：仅放行 xd:// 与 local://（本地写全拒）
		expect(chatServiceSource).toContain('ensureDeviceOnlyWriteTransport');
	});

	it('团队专家/规划工具面三处补 device-only write', () => {
		const leadIdx = indexOfOrThrow(teamSource, 'ensureDeviceOnlyWriteTransport(readOnlyTools, {');
		expect(leadIdx).toBeGreaterThan(indexOfOrThrow(teamSource, 'const readOnlyTools: Record<string, unknown> = {};'));
		const completionIdx = indexOfOrThrow(teamSource, 'ensureDeviceOnlyWriteTransport(tools as Record<string, unknown>, {');
		expect(completionIdx).toBeGreaterThan(indexOfOrThrow(teamSource, 'const allowedNames = buildSpecialistToolNames(Object.keys(fullTools), allowedTools);'));
		const expertIdx = indexOfOrThrow(teamSource, 'ensureDeviceOnlyWriteTransport(filteredTools, {');
		expect(expertIdx).toBeGreaterThan(indexOfOrThrow(teamSource, 'const filteredTools: Record<string, unknown> = {};'));
	});
	it('主轮补合成按模式分级接入审批通道（debug 放行、plan/ask 失败关闭）', () => {
		// info debug 模式注入审批回调：执行类设备 action 经审批卡放行
		expect(chatServiceSource).toContain("options.mode === 'debug' && interaction");
		expect(chatServiceSource).toContain('requestApproval: createUrlWriteApprovalFn(interaction)');
	});
});

describe('B：debug 参数化设备档位接线', () => {
	it('native debug 注册先于 xd 挂载计划（代理条目被覆盖后参与挂载）', () => {
		const debugIdx = indexOfOrThrow(chatServiceSource, "set['debug'] = declareToolTiers(aiTool({");
		const mountIdx = indexOfOrThrow(chatServiceSource, 'buildIdeXdevRuntime(set, {');
		const declaredIdx = indexOfOrThrow(chatServiceSource, 'const declaredModes: Record<string, \'essential\' | \'discoverable\'> = {};');
		expect(debugIdx).toBeLessThan(declaredIdx);
		expect(declaredIdx).toBeLessThan(mountIdx);
		// info 原晚于挂载计划的注册点已移除（防代理条目被挂载、native 条目回填顶层）
		expect(chatServiceSource.indexOf("set['debug'] = aiTool({")).toBe(-1);
	});

	it('debug/lsp 条目携带 loadMode 与 approvalTier 声明', () => {
		expect(chatServiceSource).toContain(
			"}), { loadMode: 'discoverable', approvalTier: resolveDebugDeviceApprovalTier });",
		);
		expect(chatServiceSource).toContain(
			"}), { loadMode: 'discoverable', approvalTier: resolveLspDeviceApprovalTier });",
		);
		// info memory_read 与 lsp_diagnostics 纯只读：仅声明分层档位
		const memoryIdx = indexOfOrThrow(chatServiceSource, "set['memory_read'] = declareToolTiers(aiTool({");
		expect(chatServiceSource.indexOf("}), { loadMode: 'discoverable' });", memoryIdx)).toBeGreaterThan(memoryIdx);
		const diagIdx = indexOfOrThrow(chatServiceSource, "set['lsp_diagnostics'] = declareToolTiers(aiTool({");
		expect(chatServiceSource.indexOf("}), { loadMode: 'discoverable' });", diagIdx)).toBeGreaterThan(diagIdx);
	});

	it('find 注册为 essential 顶层检索工具（不进设备面）', () => {
		// info 注册门：显式 on 必注册（readFindSettings 归一化后交给 shouldEnableFindTool 判定）
		expect(chatServiceSource).toContain('const findSettings = readFindSettings();');
		expect(chatServiceSource).toContain('if (shouldEnableFindTool(findSettings, false)) {');
		const findIdx = indexOfOrThrow(chatServiceSource, "set['find'] = declareToolTiers(aiTool({");
		const findBlock = chatServiceSource.slice(findIdx, findIdx + 5000);
		expect(findBlock).toContain("loadMode: 'essential'");
		expect(findBlock).toContain('runFind(');
		// info 检索是主循环动作：常驻顶层，绝不列进设备发现清单
		expect(chatServiceSource).not.toContain("readonlyDeviceNames.push('find'");
		// info 提示词必须给出意图路由（未知位置 → find），否则工具存在也不会被选中
		const corePromptSource = readFileSync(
			join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'resources', 'builtin-prompts', 'agent', 'system-core.md'),
			'utf8',
		);
		expect(corePromptSource).toContain('## Search routing');
		expect(corePromptSource).toContain('Unknown location');
		expect(corePromptSource).toContain('`find`');
	});

	it('参数化档位函数从只读白名单同源模块取用', () => {
		expect(chatServiceSource).toContain('resolveDebugDeviceApprovalTier,');
		expect(chatServiceSource).toContain('DEBUG_READONLY_ACTIONS,');
	});

	it('关闸回退直调补分级审批门（设备派发路径不重复弹卡）', () => {
		// info 仅 xdev 运行时缺失（关闸回退）时走直调分级门；无交互上下文按失败关闭
		expect(chatServiceSource).toContain(
			"!getThreadXdevRuntime(threadId ?? '') &&\n          resolveDebugDeviceApprovalTier({ action: input.action }) !== 'read'",
		);
		expect(chatServiceSource).toContain('当前会话无审批通道，调试执行类动作被拒绝');
		expect(chatServiceSource).toContain("resolveToolGateDecision(interaction, 'debug', { action: input.action })");
	});

	it('lsp 写类在关闸回退时走内层门，设备路径走参数化审批档', () => {
		const lspIdx = indexOfOrThrow(chatServiceSource, "set['lsp'] = declareToolTiers(aiTool({");
		const lspBlock = chatServiceSource.slice(lspIdx, lspIdx + 4000);
		// info 非只读 action（rename/code_actions）必须过内层审批门
		expect(lspBlock).toContain('!isReadonlyLspAction(input.action)');
		// info 设备路径已由 approvalTier 外层门处理，内层门只在关闸回退时生效
		expect(lspBlock).toContain("!getThreadXdevRuntime(threadId ?? '')");
		expect(lspBlock).toContain("loadMode: 'discoverable'");
		expect(lspBlock).toContain('resolveLspDeviceApprovalTier');
	});

	it('内置浏览器两工具纳入只读剥离名单与命令族设备档位', () => {
		const modeSource = readFileSync(join(__dirname, '..', 'chatModeCore.ts'), 'utf8');
		expect(modeSource).toContain("'browser_control'");
		expect(modeSource).toContain("'browserCapture'");
		const runtimeSource = readFileSync(join(__dirname, '..', 'ideXdevRuntimeCore.ts'), 'utf8');
		const execIdx = indexOfOrThrow(runtimeSource, 'const DEVICE_EXEC_TOOL_NAMES: ReadonlySet<string> = new Set([');
		const execBlock = runtimeSource.slice(execIdx, execIdx + 400);
		expect(execBlock).toContain("'browser_control'");
		expect(execBlock).toContain("'browserCapture'");
	});
});

describe('C：只读门 device scope 收窄到挂载集', () => {
	it('device 档放行前校验挂载名单，其余 scope 语义不变', () => {
		// info device 档不再无条件放行：仅挂载设备可派发（激活副作用工具拒绝）
		expect(dispatchSource).toContain("if (scope === 'device') {");
		expect(dispatchSource).toContain("writeTarget.spec.write?.scope === 'device' ? parseXdUrl(bare) : null");
		expect(dispatchSource).toContain('options.writeContext?.session?.xdevState?.mountedNames');
		expect(dispatchSource).toContain('仅挂载设备可经设备面派发');
		// info 旧的无条件 device 放行分支已移除
		expect(dispatchSource).not.toContain("const deviceWrite = scope === 'device';");
		// info 白名单集合本身不扩（sandbox/coordination/reply 三档保持）
		expect(dispatchSource).toContain(
			"const PLAN_ALLOWED_SCOPES: ReadonlySet<SchemeWriteScope> = new Set(['sandbox', 'coordination', 'reply']);",
		);
	});

	it('审批归属按挂载状态划分（激活未挂载工具不重复弹卡）', () => {
		// info 未挂载的激活工具：外层不审批，由工具自身 execute 内门（直调同口径）承担
		expect(dispatchSource).toContain('const outerApprovalOwned = options.readonlyMode || xdTarget === null || deviceMounted;');
		expect(dispatchSource).toContain('if (tier !== \'read\' && outerApprovalOwned) {');
	});
});

describe('D：plan 提示词设备发现口径（按 xdev 开关分支）', () => {
	it('设备面引导仅在 xdev 启用时追加，关闸回退广告顶层只读工具', () => {
		// info 代码侧：设备面引导以 readIdeXdevSettings().enabled 分支追加，清单按实际存在性收敛
		expect(chatServiceSource).toContain('if (readIdeXdevSettings().enabled) {');
		expect(chatServiceSource).toContain("resolveYunaLspSettings().enabled) readonlyDeviceNames.push('lsp_diagnostics')");
		// info lsp 已回迁 essential 顶层：不得再出现在设备发现清单
		expect(chatServiceSource).not.toContain("readonlyDeviceNames.push('lsp', 'lsp_diagnostics')");
		expect(chatServiceSource).toContain("if (workspaceRoot) readonlyDeviceNames.push('memory_read')");
		expect(chatServiceSource).toContain('经设备面提供');
		expect(chatServiceSource).toContain('write xd://<工具名> 派发执行');
		// info 关闸回退分支：三工具保持顶层直调，提示词同步说明
		expect(chatServiceSource).toContain('为本轮顶层可用只读工具，可直接调用');
		// info 目录文本：关闸回退时顶层保留原工具集，不再无条件引导 read xd://
		expect(planPromptSource).not.toContain('经设备面提供');
		// info 旧的顶层直调口径已移除
		for (const source of [chatServiceSource, planPromptSource]) {
			expect(source).not.toContain('web__fetch/lsp_diagnostics/lsp/memory_read');
		}
	});
});
