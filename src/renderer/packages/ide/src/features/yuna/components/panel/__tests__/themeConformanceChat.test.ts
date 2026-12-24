/**
 * themeConformanceChat.test — 对话区模型输出与卡片主题合规守卫。
 *
 * 约束：对话区组件源码不得出现硬编码颜色（#hex / rgb / rgba），
 * 不得引用 codeCli 私有主题，静态内联视觉必须收敛为样式类（仅动态值可登记白名单），
 * 且引用的 --void-* 令牌必须在 styles/*.css 中有定义。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** 对话区组件目录（已迁入 agent-chat 包） */
const PANEL_DIR = 'src/renderer/packages/agent-chat/src/components/panel';

/** 主题样式目录（已迁入 agent-chat 包） */
const STYLES_DIR = 'src/renderer/packages/agent-chat/src/styles';

/** yuna 特性根目录（新增调试 UI 的扫描基准，仍在 IDE 侧） */
const YUNA_DIR = 'src/renderer/packages/ide/src/features/yuna';

/** agent-chat 包源码根（已迁走的调试 UI 在此） */
const PKG_DIR = 'src/renderer/packages/agent-chat/src';

/** 已迁走的文件优先取包内路径，未迁走的回退 IDE 侧路径 */
function locateMovedOrOriginal(rel: string): string {
	const pkgPath = join(PKG_DIR, rel);
	return existsSync(pkgPath) ? pkgPath : join(YUNA_DIR, rel);
}

/** A 组主题合规文件（设备调用卡 / 审批卡 / 调试卡 / 只读徽标）：必须零 styles/Color 引用 */
const A_GROUP_FILES = [
	'XdevToolCallCard.tsx',
	'ToolApprovalCard.tsx',
	'CfgApprovalCard.tsx',
	'AgentReadOnlyBadge.tsx',
	'debugCard/AgentDebugCard.tsx',
	'debugCard/debugCard.styles.ts',
	'debugCard/DebugSectionRenderer.tsx',
	'debugCard/utils.ts',
	'debugCard/types.ts',
].map((name) => join(PANEL_DIR, name));

/** yuna 新增调试 UI（Dock 面板 / 底栏 Debug 标签 / 设置页适配器引导）：同样必须主题合规 */
const DEBUG_UI_FILES = [
	'components/debugDock/debugDock.styles.ts',
	'components/debugDock/DebugDockPanel.tsx',
	'components/debugDock/DebugToolbar.tsx',
	'components/debugDock/DebugLaunchModal.tsx',
	'components/debugDock/DebugSessionSelector.tsx',
	'components/debugDock/DebugThreadStackPanel.tsx',
	'components/debugDock/DebugVariableTree.tsx',
	'components/debugDock/DebugBreakpointList.tsx',
	'components/debugDock/DebugAdapterGuide.tsx',
	'components/debugDock/DebugOutputPanel.tsx',
	'components/debugDock/DebugResultSection.tsx',
	'components/editor/debugPanel/EditorBottomPanel.tsx',
	'components/settings/tools/SettingsDebugAdaptersPanel.tsx',
	'components/settings/tools/debugAdaptersPanel.styles.ts',
].map((name) => locateMovedOrOriginal(name));

/** 对话区待扫描文件（相对仓库根） */
const TARGET_FILES = [
	...A_GROUP_FILES,
	...DEBUG_UI_FILES,
	...[
		'AgentToolCard.tsx',
		'AgentDiffCard.tsx',
		'AgentCommandCard.tsx',
		'AgentEditCard.tsx',
		'AgentResultCard.tsx',
		'ComposerThoughtBlock.tsx',
		'AgentActivityGroup.tsx',
		'AgentPreflightShell.tsx',
		'PreflightThinkingItem.tsx',
	'AgentChatAcpPermissionCard.tsx',
	'agentChatAcpPermissionCard.styles.ts',
	'AgentChatAcpStatusCard.tsx',
	'agentChatAcpStatusCard.styles.ts',
	'AgentChatAcpQueueBar.tsx',
	'agentChatAcpQueueBar.styles.ts',
	'AgentChatAcpBadge.tsx',
	'agentChatAcpBadge.styles.ts',
	'AgentChatAcpPlanCard.tsx',
	'AgentChatTerminalCard.tsx',
	'AgentChatUsageBar.tsx',
	'AgentStreamingFenceCard.tsx',
	'ToolApprovalCard.tsx',
		'PlanReviewPanel.tsx',
		'TurnTimeline.tsx',
		'ModelPickerPopover.tsx',
		'ComposerContextMeter.tsx',
		'AgentBottomQueueItemRow.tsx',
		'AgentBottomQueuePanel.tsx',
		'AgentBottomTodoPanel.tsx',
		'WidgetBlock.tsx',
		'XdevToolCallCard.tsx',
		'ChatMarkdown.tsx',
	].map((name) => join(PANEL_DIR, name)),
];

/** 允许内联样式的文件与理由（仅动态值） */
const INLINE_STYLE_WHITELIST: Record<string, string> = {
	'AgentResultCard.tsx': '虚拟列表运行时计算的总高/位移动态值，无法由静态类承载',
	'TurnTimeline.tsx': '悬浮提示气泡按鼠标位置计算的 top 动态值',
	'EditorBottomPanel.tsx': '底栏高度为运行时可调值（flex/px），无法由静态类承载',
};

/** 硬编码颜色匹配（十六进制 / rgb / rgba） */
const RAW_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(/g;

/** 内联样式对象字面量匹配 */
const INLINE_STYLE_PATTERN = /style=\{\{/g;

/** 旧调色板导入匹配（禁止从 styles/Color 取值） */
const LEGACY_COLOR_IMPORT_PATTERN = /from\s+['"][^'"]*styles\/Color['"]/g;

/** CSS 中的 --void-* 令牌定义匹配 */
const TOKEN_DEFINE_PATTERN = /(--void-[a-z0-9-]+)\s*:/g;

/** 源码中的 --void-* 令牌引用匹配 */
const TOKEN_USAGE_PATTERN = /var\(\s*(--void-[a-z0-9-]+)/g;

/** 读取目标文件源码 */
function readTarget(file: string): string {
	return readFileSync(file, 'utf8');
}

/** 判断文件是否登记了内联样式白名单 */
function inlineStyleReason(file: string): string | undefined {
	return INLINE_STYLE_WHITELIST[file.replace(/\\/g, '/').split('/').pop() ?? ''];
}

/** 收集 styles/*.css 中已定义的 --void-* 令牌 */
function collectDefinedTokens(): Set<string> {
	// info 已定义令牌集合
	const defined = new Set<string>();
	for (const name of readdirSync(STYLES_DIR)) {
		if (!name.endsWith('.css')) {
			continue;
		}
		// info 当前样式文件源码
		const css = readFileSync(join(STYLES_DIR, name), 'utf8');
		for (const match of css.matchAll(TOKEN_DEFINE_PATTERN)) {
			defined.add(match[1]);
		}
	}
	return defined;
}

describe('对话区主题合规', () => {
	it('源码不含硬编码颜色（颜色必须走 var(--void-*) 令牌）', () => {
		// info 违规明细
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			for (const match of readTarget(file).matchAll(RAW_COLOR_PATTERN)) {
				problems.push(`${file}: 硬编码颜色 ${match[0]}`);
			}
		}
		expect(problems).toEqual([]);
	});

	it('A 组卡片不引用旧调色板 styles/Color', () => {
		// info 违规明细
		const problems: string[] = [];
		for (const file of A_GROUP_FILES) {
			if (/from\s+['"][^'"]*styles\/Color['"]/.test(readTarget(file))) {
				problems.push(`${file}: 引用了 styles/Color 旧调色板`);
			}
		}
		expect(problems).toEqual([]);
	});

	it('对话区组件不引用旧调色板 styles/Color', () => {
		// info 违规明细
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			if (LEGACY_COLOR_IMPORT_PATTERN.test(readTarget(file))) {
				problems.push(`${file}: 引用了旧调色板 styles/Color`);
			}
			LEGACY_COLOR_IMPORT_PATTERN.lastIndex = 0;
		}
		expect(problems).toEqual([]);
	});

	it('对话区组件不引用 codeCliTheme', () => {
		// info 违规明细
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			if (readTarget(file).includes('codeCliTheme')) {
				problems.push(`${file}: 引用了 codeCli 私有主题`);
			}
		}
		expect(problems).toEqual([]);
	});

	it('内联样式仅保留已登记的动态值', () => {
		// info 违规明细
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			// info 当前文件内联样式出现次数
			const count = [...readTarget(file).matchAll(INLINE_STYLE_PATTERN)].length;
			if (count === 0) {
				continue;
			}
			if (!inlineStyleReason(file)) {
				problems.push(`${file}: 出现 ${count} 处内联样式，未登记白名单`);
			}
		}
		expect(problems).toEqual([]);
	});

	it('引用的 --void-* 令牌均在 styles/*.css 中定义', () => {
		// info 已定义令牌集合
		const defined = collectDefinedTokens();
		// info 缺失令牌明细
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			for (const match of readTarget(file).matchAll(TOKEN_USAGE_PATTERN)) {
				if (!defined.has(match[1])) {
					problems.push(`${file}: 未定义令牌 ${match[1]}`);
				}
			}
		}
		expect(problems).toEqual([]);
	});
});
