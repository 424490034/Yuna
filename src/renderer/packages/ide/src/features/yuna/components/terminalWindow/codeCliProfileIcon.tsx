/**
 * codeCli 动态终端 profile 品牌图标（@lobehub/icons 单色 SVG，跟随主题文字色）。
 *
 * 动态 profile id 形如 `builtin:codecli-<toolId>`，从中提取工具 id 后查
 * settings/codeCli 的 CLI_TOOLS 品牌映射；非 codeCli profile 返回 null 由
 * 调用方回退默认终端图标。
 */

import type { ReactNode } from 'react';
import { CLI_TOOLS } from '../../../../../../agent-chat/src/components/settings/codeCli/cliTools';

// info 动态 profile id 前缀（与主进程 terminalCodeCliProfiles 的拼接约定一致）
const CODECLI_PROFILE_ID_PREFIX = 'builtin:codecli-';

// info 从 profile id 提取 codeCli 工具 id；非 codeCli profile 返回 null
export function extractCodeCliToolId(profileId: string): string | null {
	return profileId.startsWith(CODECLI_PROFILE_ID_PREFIX)
		? profileId.slice(CODECLI_PROFILE_ID_PREFIX.length)
		: null;
}

// info 查询工具品牌图标组件（未收录工具返回 null）
export function getCodeCliProfileIconComponent(profileId: string): (() => ReactNode) | null {
	const toolId = extractCodeCliToolId(profileId);
	if (!toolId) {
		return null;
	}
	const tool = CLI_TOOLS.find((item) => item.value === toolId);
	return tool ? (tool.icon as unknown as () => ReactNode) : null;
}

/**
 * 品牌图标渲染组件：codeCli 动态 profile 渲染品牌 icon，
 * 其他 profile 原样渲染 fallback（默认终端/SSH 图标）。
 */
export function CodeCliProfileBrandIcon({ profileId, fallback }: { profileId: string; fallback: ReactNode }) {
	const Brand = getCodeCliProfileIconComponent(profileId);
	if (!Brand) {
		return <>{fallback}</>;
	}
	return (
		<span className="ref-uterm-brand-icon" aria-hidden>
			<Brand />
		</span>
	);
}
