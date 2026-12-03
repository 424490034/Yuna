/**
 * pluginSlotAliasMap — DSH 生态插件槽位名 → 宿主槽位名映射（渲染层）。
 *
 * 背景：dsh 生态插件（如 dsh-connect-workbuddy、dsh-pet）按 DSH 宿主的槽位词表
 * 注册 UI（settings.section、conversation.composer.dock 等），与本项目槽位命名
 * 体系（chat.composer.above、settings.plugins.detail 等）不同。本模块提供一层
 * 纯函数映射，让插件贡献落到语义对应的宿主槽位上。
 *
 * 口径：
 *   - 映射不到的槽位丢弃（返回 null），由激活层记录原因，不注册不渲染
 *   - 同名槽位（已在宿主词表内）原样放行
 */
import { HOST_SLOT_IDS } from './pluginSlotsCore';

/** 宿主内置槽位 id 集合（单一来源：pluginSlotsCore.HOST_SLOT_IDS） */
const hostSlotIds = new Set<string>(HOST_SLOT_IDS);

/** DSH 槽位名 → 宿主槽位名映射表 */
const DSH_SLOT_TO_HOST: Readonly<Record<string, string>> = {
  // info DSH 设置页插件分区 → 本项目插件详情补充面板
  'settings.section': 'settings.plugins.detail',
  // info DSH 输入框行内右侧胶囊 → 本项目输入框操作行
  'conversation.input.right': 'chat.composer.actions',
  // info DSH 输入框下方 ambient 行 → 本项目输入框上方扩展条
  'conversation.composer.dock': 'chat.composer.above',
  // info DSH 右侧栏会话面板 tab → 本项目右侧栏插件 tab
  'sidebar.right.pane.tab': 'sidebar.right.tab',
  // info DSH 插件整页面板 → 本项目右侧栏插件 tab（入口与面板同体系）
  main: 'sidebar.right.tab',
  // info DSH 全屏浮层（桌宠 overlay 等）已由宿主原生收编：shell.overlay 同名直达，无需映射
};

/**
 * 映射插件声明的槽位名到宿主槽位名
 *
 * @param slotId 插件侧槽位名
 * @returns 宿主槽位名；无法映射时为 null
 */
export function mapPluginSlotId(slotId: string): string | null {
  const trimmed = typeof slotId === 'string' ? slotId.trim() : '';
  if (!trimmed) {
    return null;
  }
  if (hostSlotIds.has(trimmed)) {
    return trimmed;
  }
  return DSH_SLOT_TO_HOST[trimmed] ?? null;
}
