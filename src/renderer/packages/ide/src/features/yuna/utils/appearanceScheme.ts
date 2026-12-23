/** 明暗方案与外观设置的目标值计算：先得到目标设置，再一次性写入 DOM */
import {
	appearanceMatchesThemePreset,
	applyThemePresetToAppearance,
	replaceBuiltinChromeColorsForScheme,
	shouldMigrateChromeWhenLeavingScheme,
	type AppAppearanceSettings,
} from '../../../../../agent-chat/src/utils/appearanceSettings';

/** 返回与目标方案相反的一方（用于判定自定义配色是否属于离开该方案时应迁移的自动色） */
function oppositeScheme(scheme: 'light' | 'dark'): 'light' | 'dark' {
	return scheme === 'light' ? 'dark' : 'light';
}

/**
 * 计算目标方案下应落到 DOM 的外观设置。
 * - 内置/预设：颜色必须等于目标方案的预设值，不一致即按预设重算（覆盖上一方案残留的配色）；
 * - 自定义：仅当配色属于相反方案的自动/内置色时才迁移，否则原样保留用户配色。
 * 返回值与入参为同一引用时表示无需调整。
 */
export function resolveAppearanceForScheme(
	current: AppAppearanceSettings,
	scheme: 'light' | 'dark'
): AppAppearanceSettings {
	if (current.themePresetId !== 'custom') {
		if (appearanceMatchesThemePreset(current, current.themePresetId, scheme)) {
			return current;
		}
		return applyThemePresetToAppearance(current, current.themePresetId, scheme);
	}
	if (!shouldMigrateChromeWhenLeavingScheme(current, oppositeScheme(scheme))) {
		return current;
	}
	return replaceBuiltinChromeColorsForScheme(current, scheme);
}
