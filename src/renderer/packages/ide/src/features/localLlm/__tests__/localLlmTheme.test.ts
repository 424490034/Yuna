/**
 * 语义主题角色映射测试。
 */
import {
  LOCAL_LLM_THEME_VARIABLES,
  localLlmTheme,
  readLocalLlmThemeRole,
  type LocalLlmThemeRole,
} from '../theme/localLlmTheme';

// 接口要求必须存在的语义角色
const REQUIRED_ROLES: LocalLlmThemeRole[] = [
  'background',
  'panel',
  'overlay',
  'border',
  'textPrimary',
  'textSecondary',
  'textMuted',
  'hover',
  'selected',
  'accent',
  'success',
  'warning',
  'danger',
  'scrim',
  'shadow',
];

describe('localLlmTheme', () => {
  it('所有语义角色都映射到共享 --void-* 令牌，不保存固定色值', () => {
    // 逐个角色校验变量引用
    (Object.keys(LOCAL_LLM_THEME_VARIABLES) as LocalLlmThemeRole[]).forEach((role) => {
      expect(LOCAL_LLM_THEME_VARIABLES[role]).toMatch(/^--void-/);
      expect(localLlmTheme[role]).toBe(`var(${LOCAL_LLM_THEME_VARIABLES[role]})`);
    });
    // 必须覆盖的语义角色
    REQUIRED_ROLES.forEach((role) => {
      expect(LOCAL_LLM_THEME_VARIABLES[role]).toBeDefined();
    });
    // 角色表不能包含写死的颜色值
    expect(Object.values(localLlmTheme).join(' ')).not.toMatch(/#[0-9a-f]{3,8}|rgba?\(/i);
  });

  it('同一角色随主题令牌变化即时解析出不同值', () => {
    // 使用独立元素模拟主题令牌切换
    const element = document.createElement('div');
    document.body.appendChild(element);

    // 模拟深色主题令牌
    element.style.setProperty('--void-bg-0', '#11171c');
    const dark = readLocalLlmThemeRole(element, 'background');
    // 模拟浅色主题令牌
    element.style.setProperty('--void-bg-0', '#e8edf5');
    const light = readLocalLlmThemeRole(element, 'background');

    expect(dark).toBe('#11171c');
    expect(light).toBe('#e8edf5');
    expect(dark).not.toBe(light);
    // 引用仍是同一个主题变量
    expect(localLlmTheme.background).toBe('var(--void-bg-0)');
    element.remove();
  });

  it('元素缺失时安全返回空字符串', () => {
    expect(readLocalLlmThemeRole(null, 'panel')).toBe('');
  });
});
