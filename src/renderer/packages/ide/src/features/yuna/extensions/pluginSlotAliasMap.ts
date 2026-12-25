/**
 * pluginSlotAliasMap — DSH 官方槽位词汇 → 宿主槽位名保持一致层（渲染层）。
 *
 * 保持一致官方语义（块3）：dsh 客户端插件的槽位词汇是官方 SlotMap 声明面
 * （ui-layout/ui-conversation/ui-chat/ui-sidebar-* 等 shell 包 declaration-merge），
 * 插件按官方名注册（`ctx.slots.register({name}, component)`）。本模块把官方名
 * 映射到宿主语义对应的表面——映射表随官方词汇演进（一次保持一致），不随单个插件改动。
 *
 * 口径：
 *   - 官方名映射不到宿主表面时丢弃（返回 null），由激活层记录原因；宿主后续
 *     增补表面时只需在映射表加一行，插件零改动
 *   - 同名槽位（已在宿主词表内）原样放行
 *   - `listUnmappedOfficialSlotIds` 暴露宿主未保持一致的官方词汇（诊断与表面规划用）
 */
import { HOST_SLOT_IDS } from '../../../../../agent-chat/src/extensions/pluginSlotsCore';

/** 宿主内置槽位 id 集合（单一来源：pluginSlotsCore.HOST_SLOT_IDS） */
const hostSlotIds = new Set<string>(HOST_SLOT_IDS);

/**
 * 官方 SlotMap 词汇 → 宿主槽位名映射表
 *
 * 数据源：官方 SlotMap 声明面盘点（harness packages/client 各 shell 包
 * declaration-merge；`ctx.slots.register` 形状 `{name, ...kindOptions}`）。
 * 每行是一条「官方词汇语义 = 宿主表面」的保持一致声明，属于宿主表面能力
 * 而非插件适配。
 */
const OFFICIAL_SLOT_TO_HOST: Readonly<Record<string, string>> = {
  // ── shell 框架面 ──
  sidebar: 'sidebar.panellist',
  rightbar: 'sidebar.right.tab',
  // ── 设置分区 ──
  // info settings.section 与 settings.section.icon 已作为宿主同名槽直接承接。
  // info DSH 插件行配置视图（keyed：包名#rowId）→ 本项目插件卡配置页视图
  //      （owner props：PluginConfigViewProps {view:'page'|'summary', form?}；宿主在配置页容器注入）
  'plugins.row.config': 'settings.plugins.rowConfig',
  // ── 输入框区（ui-conversation composer 面） ──
  // info DSH 输入框行内右侧胶囊 → 本项目输入框操作行
  'conversation.input.right': 'chat.composer.actions',
  // info DSH 模型选择器行内插件徽标（single/session，inline 非交互；官方 ui-model-selection
  //      ModelSelect 每个模型选项行经 renderSlot 渲染，owner = {provider, model, placement,
  //      selected}，selection 由宿主 owner 管控）→ 本项目模型行徽标位（keyed：模型条目 id）
  'conversation.input.model.label': 'chat.model.option.label',
  // info DSH 输入框行内左侧胶囊 → 本项目输入框操作行（同表面，行内两侧同语义）
  'conversation.input.left': 'chat.composer.actions',
  // info DSH 输入框上方扩展区（官方 conversation.input.dock）→ 本项目输入框上方扩展条
  'conversation.input.dock': 'chat.composer.above',
  // info DSH 输入框下方 ambient 行 → 本项目输入框上方扩展条（宿主无输入框下方带，就近收编）
  'conversation.composer.dock': 'chat.composer.above',
  // ── 会话头部（conversation.session.header.*） ──
  // info DSH 头部右侧角位（single）→ 本项目头部右侧区
  'conversation.session.header.corner': 'chat.header.right',
  // info DSH 头部右侧工具列表（list）→ 本项目头部右侧区
  'conversation.session.header.utilities': 'chat.header.right',
  // ── 消息附加区（ui-chat turn 尾面） ──
  // info DSH 回合尾部附加区 → 本项目消息底部附加区（回合级与消息级在宿主同为消息出口）
  'conversation.chat.turnTail': 'chat.message.after',
  // info DSH 助手消息操作条 → 本项目消息底部附加区
  'conversation.chat.assistant-actions': 'chat.message.after',
  // ── 右侧栏与整页面板 ──
  // info DSH 右侧栏会话面板 tab → 本项目右侧栏插件 tab
  'sidebar.right.pane.tab': 'sidebar.right.tab',
  // info DSH 插件整页面板 → 本项目右侧栏插件 tab（入口与面板同体系）
  main: 'sidebar.right.tab',
  // info DSH 全屏浮层（桌宠 overlay 等）已由宿主原生收编：shell.overlay 同名直达，无需映射
  // info DSH 帧级额度通知链（官方语义：条目按错误码认领可替换通用 Toast；workbuddy 弃权示例）
  //      → 本项目失败轮错误横幅的插件补充面（AgentErrorBanner 按认领渲染）
  'shell.quota-notice': 'shell.quotaNotice',
  // info DSH 插件页 tab（官方 PluginManagerPage tab 体系：id 为 tab 键、label 为 tab 名，
  //      官方发现页 dsh-market 经此注册「发现」tab）→ 本项目插件管理面板的 tab 表面
  'plugins.tab': 'settings.plugins.tab',
  // info DSH bundle 自身配置区（keyed：包名；owner PluginConfigViewProps，与 row.config 同形态，
  //      官方渲染在 bundle 页描述与行列表之间）→ 本项目行配置页表面（同容器复用，keyed 键即插件贡献键）
  'plugins.bundle.config': 'settings.plugins.rowConfig',
  // info DSH 插件详情页头部操作控件（list；owner PluginDetailProps {subject}）→
  //      本项目插件配置弹窗头部操作区
  'plugins.detail.actions': 'settings.plugins.detailActions',
  // info 旧版生态插件配置页卡片槽（dshmarket 等 keyed 注册）→ 宿主插件条目卡片槽
  'settings.plugin.item': 'plugins.item',
  // ── 官方最新 SlotMap 剩余表面：优先收编到语义最近的 IDE 已有表面 ──
  'conversation.chat.reasoning.body': 'chat.message.after',
  'conversation.composer.bar': 'chat.composer.actions',
  'conversation.header': 'chat.header.right',
  'conversation.header.leading': 'chat.header.right',
  'conversation.hero.headline': 'chat.composer.above',
  'conversation.hero.workspace.directoryFlow': 'chat.composer.above',
  'conversation.hero.workspace.mark': 'chat.composer.above',
  'conversation.input.model': 'chat.composer.actions',
  'conversation.input.model.options': 'chat.model.option.label',
  'conversation.input.model.pane': 'chat.composer.actions',
  'conversation.input.model.teamIcon': 'chat.model.option.label',
  'conversation.session': 'conversation.view',
  'conversation.session.panel.environment.row': 'conversation.session.panel.section',
  'conversation.session.panel.section.actions': 'conversation.session.panel.section',
  'conversation.user.text.node': 'chat.message.after',
  'deliverables.review.file.actions': 'chat.message.after',
  'main.conversation': 'conversation.view',
  'plugins.section.detail': 'settings.plugins.detail',
  'rightbar.session': 'sidebar.right.tab',
  'settings.launcher.notifications': 'settings.notice',
  'settings.launcher.notice': 'settings.notice',
  'settings.launcher.trigger': 'settings.trigger',
  'settings.launcher.header': 'settings.header',
  'settings.launcher.action': 'settings.action',
  'settings.launcher.close': 'settings.close',
  'settings.launcher.onboarding': 'settings.onboarding',
  'settings.models.footer': 'settings.section',
  'settings.models.provider-card': 'settings.section',
  'settings.models.sign-in': 'settings.section',
  'settings.remoteConnection.content': 'settings.section',
  'settings.remoteConnection.extensions': 'settings.section',
  'shell.bottom': 'shell.overlay',
  'shell.leading': 'shell.overlay',
  'sidebar.brand.mark': 'sidebar.panellist',
  'sidebar.brand.name': 'sidebar.panellist',
  'sidebar.panellist.actions': 'sidebar.panellist',
  'sidebar.panellist.trailing': 'sidebar.panellist',
  'sidebar.right.pane.tab.title': 'sidebar.right.tab',
  'sidebar.right.tab.document': 'sidebar.right.tab',
  'sidebar.right.tab.document.action': 'sidebar.right.tab',
  'sidebar.right.tab.document.actions': 'sidebar.right.tab',
  'sidebar.right.tab.document.office.native': 'sidebar.right.tab',
  'sidebar.right.tab.document.office.native.action': 'sidebar.right.tab',
  'sidebar.right.tab.document.office.pdf': 'sidebar.right.tab',
  'sidebar.right.tab.document.office.pdf.action': 'sidebar.right.tab',
  'sidebar.right.tab.document.office.spreadsheet': 'sidebar.right.tab',
  'sidebar.right.tab.document.unpreviewable': 'sidebar.right.tab',
  'sidebar.right.tab.files.actions': 'sidebar.right.tab',
  'sidebar.right.tab.guide': 'sidebar.right.tab',
  'sidebar.right.tab.guide.actions': 'sidebar.right.tab',
  'sidebar.right.tab.guide.entry': 'sidebar.right.tab',
  'sidebar.right.tab.menu.item': 'sidebar.right.tab',
  'sidebar.session.row.hover': 'sidebar.workspaces',
  'sidebar.session.row.leading': 'sidebar.workspaces',
  'sidebar.session.row.trailing': 'sidebar.workspaces',
  'sidebar.toggle.badge': 'sidebar.panellist',
  'sidebar.workspaces.directoryFlow': 'sidebar.workspaces',
  'sidebar.workspaces.header.action': 'sidebar.workspaces',
  'sidebar.workspaces.session.menu.item': 'sidebar.workspaces',
  'sidebar.workspaces.session.row.action': 'sidebar.workspaces',
  'workspace.picker.directoryFlow': 'sidebar.workspaces',
  'workspace.toast': 'shell.overlay',
};

/** 官方词汇表全集（盘点自官方 SlotMap 声明面；宿主未保持一致的子集即表面缺口） */
const OFFICIAL_SLOT_VOCABULARY: readonly string[] = [
  // shell 框架面（ui-layout）
  'sidebar',
  'main',
  'rightbar',
  'shell.bottom',
  'shell.overlay',
  'shell.leading',
  // ui-conversation 会话面
  'conversation.session',
  'conversation.view',
  'conversation.composer',
  'conversation.composer.bar',
  'conversation.composer.dock',
  'conversation.input.dock',
  'conversation.input.overlay',
  'conversation.input.left',
  'conversation.input.right',
  'conversation.input.attachments',
  'conversation.input.plan',
  'conversation.input.permission',
  'conversation.input.model',
  'conversation.input.model.label',
  'conversation.input.activity',
  'conversation.input.placeholder',
  'conversation.session.header',
  'conversation.session.header.leading',
  'conversation.session.header.actions',
  'conversation.session.header.utilities',
  'conversation.session.header.corner',
  'conversation.session.header.lineage',
  'conversation.session.header.views.actions',
  'conversation.hero.workspace',
  'conversation.hero.frame',
  'conversation.hero.brand.mark',
  'conversation.hero.agentPreset',
  'conversation.hero.options',
  'conversation.hero.headline',
  // ui-chat 内容面
  'conversation.chat.flow',
  'conversation.chat.node',
  'conversation.chat.user.before',
  'conversation.chat.aside',
  'conversation.chat.text-interaction',
  'conversation.chat.commandview',
  'conversation.chat.turnTail',
  'conversation.chat.assistant-actions',
  'conversation.chat.message.images',
  'conversation.chat.user.images',
  'shell.quota-notice',
  // 右侧栏面（ui-sidebar / ui-sidebar-right）
  'rightbar.session',
  'sidebar.right.pane.tab',
  'sidebar.right.pane.tab.title',
  'sidebar.right.tab.guide',
  'sidebar.right.tab.guide.actions',
  'sidebar.right.tab.guide.entry',
  'sidebar.right.tab.menu.item',
  'sidebar.workspaces',
  'sidebar.panellist',
  'sidebar.settings',
  'sidebar.footer.action',
  'sidebar.brand.*',
  'sidebar.panel.*',
  // 设置面
  'settings.section',
  'settings.section.icon',
  // info sidebar.settings（上方已列）是官方 settings shell 自有的 store seat 槽（dsh-client-ui-settings-general
  //      注册，插件经 ctx.slots.entries(key)[0].store 驱动 openSection 等 shell 动作）：
  //      宿主为 owner，插件不注册组件面，经 dshSettingsShellStore 桥接
  'settings.general.group',
  'settings.launcher',
  'settings.launcher.notice',
  'settings.launcher.trigger',
  'settings.launcher.header',
  'settings.launcher.action',
  'settings.launcher.close',
  'settings.launcher.onboarding',
  'settings.launcher.notifications',
  'settings.models.*',
  'settings.remoteConnection.*',
  // info 第四轮 P1 补全：官方 settings shell 完整契约面（dsh-client-ui-settings slots.d.ts）
  'settings.notice',
  'settings.trigger',
  'settings.header',
  'settings.action',
  'settings.close',
  'settings.onboarding',
  'settings.general.item',
  'settings.general.group.display.item',
  'settings.general.group.interaction.item',
  'settings.general.group.notifications.item',
  'settings.general.group.data.item',
  'settings.general.group.updates.item',
  // 插件管理面
  'plugins.tab',
  'plugins.add.actions',
  'plugins.item',
  'plugins.item.control',
  'plugins.item.preview',
  'plugins.bundle.settings',
  'plugins.bundle.config',
  'plugins.row.config',
  'plugins.bundle.activation',
  // info 第四轮 P1 补全：插件详情徽标与分区（官方 plugin-manager slot-contract）
  'plugins.detail.actions',
  'plugins.detail.badge',
  'plugins.detail.section',
  // 其他面
  'tool.call.toolview',
  'tool.call.images',
  'tool.view.cordis',
  'contextMenu.icon',
  'contextMenu.content',
  'conversation.approval.card',
  'conversation.approval.detail',
  'conversation.plan-review.actions',
  'conversation.session.panel.section',
  'conversation.session.panel.indicator',
  // info rc.1 session-panel activity 体系：indicator 槽已删但保留映射（旧插件静默丢弃面），
  //      新增 5 个 activity keyed 槽（官方 slots.ts head 17-57；宿主同名直达）
  'conversation.session.panel.activity.icon',
  'conversation.session.panel.activity.item.status',
  'conversation.session.panel.activity.item.details',
  'conversation.session.panel.activity.item.content',
  'conversation.session.panel.activity.item.actions',
  // info rc.1 ui-chat 新槽（UserActionOwnerProps{messageId}；list/session）
  'conversation.chat.user-actions',
  'deliverables.file.actions',
  'conversation.trajectory.images',
  'sidebar.chat.conversation',
  // 最新官方 SlotMap 增量（已由上方映射到 IDE 最近表面）。
  'conversation.chat.reasoning.body',
  'conversation.header',
  'conversation.header.leading',
  'conversation.hero.workspace.directoryFlow',
  'conversation.hero.workspace.mark',
  'conversation.input.model.options',
  'conversation.input.model.pane',
  'conversation.input.model.teamIcon',
  'conversation.session.panel.environment.row',
  'conversation.session.panel.section.actions',
  'conversation.user.text.node',
  'deliverables.review.file.actions',
  'main.conversation',
  'plugins.section.detail',
  'settings.models.footer',
  'settings.models.provider-card',
  'settings.models.sign-in',
  'settings.remoteConnection.content',
  'settings.remoteConnection.extensions',
  'sidebar.brand.mark',
  'sidebar.brand.name',
  'sidebar.panellist.actions',
  'sidebar.panellist.trailing',
  'sidebar.right.tab.document',
  'sidebar.right.tab.document.action',
  'sidebar.right.tab.document.actions',
  'sidebar.right.tab.document.office.native',
  'sidebar.right.tab.document.office.native.action',
  'sidebar.right.tab.document.office.pdf',
  'sidebar.right.tab.document.office.pdf.action',
  'sidebar.right.tab.document.office.spreadsheet',
  'sidebar.right.tab.document.unpreviewable',
  'sidebar.right.tab.files.actions',
  'sidebar.session.row.hover',
  'sidebar.session.row.leading',
  'sidebar.session.row.trailing',
  'sidebar.toggle.badge',
  'sidebar.workspaces.directoryFlow',
  'sidebar.workspaces.header.action',
  'sidebar.workspaces.session.menu.item',
  'sidebar.workspaces.session.row.action',
  'workspace.picker.directoryFlow',
  'workspace.toast',
  // info 2026-12-20 对照 DSH 0.3.0-rc.4 SlotMap 新增但 IDE 尚无等价容器的官方出口。
  // 这些名称保留在权威词汇表中，避免诊断把缺口误报为“无未映射契约”。
  'connectors.actions',
  'connectors.custom',
  'conversation.chat.markdown.fence',
  'devtools.bottom.tab',
  'forge.change-request.card.actions',
  'forge.changes.file.menu',
  'forge.changes.toolbar',
  'forge.diff.comment.actions',
  'forge.diff.line.annotation',
  'forge.review.conversation',
];

/** 官方通配词汇前缀（词表中 `prefix.*` 形态的展开面：同名直达宿主，其余丢弃） */
const OFFICIAL_WILDCARD_PREFIXES: readonly string[] = [
  'sidebar.brand.',
  'sidebar.panel.',
  'settings.models.',
  'settings.remoteConnection.',
];

/**
 * 判断官方名是否命中通配词汇（`prefix.*` 语义：前缀相同即映射为宿主同名）
 *
 * @param slotId 官方槽位名
 * @returns 是否命中通配词
 */
function matchesWildcard(slotId: string): boolean {
  return OFFICIAL_WILDCARD_PREFIXES.some((prefix) => slotId.startsWith(prefix));
}

/**
 * 映射插件声明的槽位名到宿主槽位名
 *
 * @param slotId 插件侧槽位名（官方 dsh 词汇或宿主同名）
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
  const mapped = OFFICIAL_SLOT_TO_HOST[trimmed];
  if (mapped) {
    return mapped;
  }
  // info 通配词汇（`prefix.*`）：命中前缀的官方名按宿主同名直达（第四轮 P1 收编）
  if (matchesWildcard(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * 读取宿主未保持一致的官方槽位词汇（官方词表 − 已映射集 − 通配面）
 *
 * @returns 未保持一致官方名数组（词表口径稳定，不随单个插件变化）
 */
export function listUnmappedOfficialSlotIds(): string[] {
  const mapped = new Set(Object.keys(OFFICIAL_SLOT_TO_HOST));
  return OFFICIAL_SLOT_VOCABULARY.filter(
    (name) => !hostSlotIds.has(name) && !mapped.has(name) && !matchesWildcard(name),
  );
}
