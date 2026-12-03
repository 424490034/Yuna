/**
 * petMenuModel — 桌宠菜单与对话总线契约（类型 + 常量 + 收纳/合并纯函数）。
 *
 * 第三方菜单项经主进程 `pet:menu-items` 推送（未就绪时推送为空，「更多」区不渲染属预期，不 mock）；
 * 点击经 `pet:menu-click` 上报负载 `{ owner, label, petId }` 由主进程转 menu/events 消费队列。
 * 对话打开/发送/回复三个事件名与负载类型集中在此，菜单与对话窗共用同一套契约。
 */
import type { PetChatAttachment } from './hooks/petChatModel';

/** 菜单项动作 id */
export type PetMenuItemId =
  | 'board'
  | 'tasks'
  | 'voice'
  | 'voiceAnnounce'
  | 'feed'
  | 'chat'
  | 'whisper'
  | 'weather'
  | 'balance'
  | 'todos'
  | 'sleep'
  | 'home'
  | 'manage'
  | 'settings'
  | 'pack'
  | 'skin'
  | 'hide'
  | 'quit'
  | 'more';

/** 菜单项定义 */
export type PetMenuItem = {
  /** 动作 id */
  id: PetMenuItemId;
  /** 展示文案 */
  label: string;
  /** 置灰（不可点） */
  disabled?: boolean;
  /** 分组分隔线（该项之前插入） */
  separatedBefore?: boolean;
};

/** 第三方菜单项（主进程 pet:menu-items 推送负载元素） */
export type PetThirdMenuItem = {
  /** 注册方唯一标识（重名 label 时分子菜单标题） */
  owner: string;
  /** 展示文案 */
  label: string;
};

/** 第三方菜单项推送事件名（主进程 → 渲染层；Task 17 主进程端落地） */
export const PET_MENU_ITEMS_EVENT = 'pet:menu-items';

/** 第三方菜单项点击上报通道（渲染层 → 主进程；Task 17 转 menu/events 消费队列） */
export const PET_MENU_CLICK_CHANNEL = 'pet:menu-click';

/** 第三方项点击上报负载 */
export type PetMenuClickPayload = {
  /** 注册方唯一标识 */
  owner: string;
  /** 展示文案 */
  label: string;
  /** 触发实例 id */
  petId: string;
};

/** 天气查询事件名（消费方 Task 12） */
export const PET_WEATHER_REFRESH_EVENT = 'pet-weather:refresh';

/** 余额查询事件名（消费方 Task 13） */
export const PET_BALANCE_REFRESH_EVENT = 'pet-balance:refresh';

/** 待办面板打开事件名（消费方 Task 14） */
export const PET_TODOS_OPEN_EVENT = 'pet-todos:open';

/** 对话窗打开事件名（渲染层内部总线；对话窗消费） */
export const PET_CHAT_OPEN_EVENT = 'pet-chat:open';

/** 对话窗打开事件负载 */
export type PetChatOpenDetail = {
  /** 触发实例 id */
  petId: string;
};

/** 对话发送事件名（对话窗 → 宠物对话内核；负载携带实例 id、正文与可选附件） */
export const PET_CHAT_SEND_EVENT = 'pet-chat:send';

/** 对话发送事件负载 */
export type PetChatSendDetail = {
  /** 触发实例 id */
  petId: string;
  /** 发送文本 */
  text: string;
  /** 随本轮派发的图片附件（落盘后引用；仅影响本轮，不进记忆正文） */
  attachment?: PetChatAttachment;
};

/** 对话轮次结束事件名（宠物对话内核 → 对话窗；一轮落盘后通知对话窗刷新列表与忙态） */
export const PET_CHAT_REPLY_EVENT = 'pet-chat:reply';

/** 对话轮次结束事件负载 */
export type PetChatReplyDetail = {
  /** 触发实例 id */
  petId: string;
  /** 本轮是否成功（忙态/失败时为 false） */
  ok: boolean;
  /** 失败原因（成功时缺省；对话窗 inline 提示） */
  error?: string;
};

/** 菜单动作分发事件名（渲染层内部总线；usePetEventHandlers 消费路由） */
export const PET_MENU_ACTION_EVENT = 'pet-menu:action';

/** 天气/余额事件负载 */
export type PetRefreshDetail = {
  /** 触发实例 id */
  petId: string;
};

/** 待办打开事件负载 */
export type PetTodosOpenDetail = {
  /** 触发实例 id */
  petId: string;
};

/** 菜单动作事件负载 */
export type PetMenuActionDetail = {
  /** 动作 id（weather/balance/chat/todos/sleep/home/manage） */
  action: Exclude<PetMenuItemId, 'more'>;
  /** 触发实例 id */
  petId: string;
};

/** 菜单动作 id 联合（扩展动作子集，供类型窄化） */
export type PetMenuActionId = Extract<
  PetMenuItemId,
  'weather' | 'balance' | 'chat' | 'whisper' | 'todos' | 'sleep' | 'home' | 'manage'
>;

/** 菜单动作 id 集合（点击时附带 pet-menu:action 事件的扩展动作） */
const PET_MENU_ACTION_ID_SET: ReadonlySet<string> = new Set([
  'weather',
  'balance',
  'chat',
  'whisper',
  'todos',
  'sleep',
  'home',
  'manage',
]);

/** 菜单项 id 是否为扩展动作（类型守卫；命中时窄化为 PetMenuActionId） */
export const isPetMenuActionId = (id: PetMenuItemId): id is PetMenuActionId =>
  PET_MENU_ACTION_ID_SET.has(id);

/** 扩展区块动作 id 集合（幂等插入判定；weather/balance/chat 走占位替换不参与） */
const PET_MENU_EXTENDED_ID_SET: ReadonlySet<string> = new Set(['todos', 'sleep', 'home', 'manage']);

/** 「更多」收纳视图（唯一 label 平铺 / 重名按 owner 分组） */
export type PetThirdMenuView =
  | { mode: 'flat'; entries: PetThirdMenuItem[] }
  | { mode: 'byOwner'; groups: { owner: string; items: PetThirdMenuItem[] }[] };

/** 「更多」收纳：label 在全部第三方项唯一时平铺，出现重名时按 owner 分子菜单 */
export const groupThirdMenuItems = (items: PetThirdMenuItem[]): PetThirdMenuView => {
  /** label 计数表 */
  const labelCounts = new Map<string, number>();
  for (const item of items) {
    labelCounts.set(item.label, (labelCounts.get(item.label) ?? 0) + 1);
  }
  /** 是否存在重名 label */
  const hasDuplicate = Array.from(labelCounts.values()).some((count) => count > 1);
  if (!hasDuplicate) {
    return { mode: 'flat', entries: [...items] };
  }
  /** owner 分组（按首次出现顺序） */
  const groups: { owner: string; items: PetThirdMenuItem[] }[] = [];
  /** owner → 分组下标映射 */
  const ownerIndex = new Map<string, number>();
  for (const item of items) {
    /** 该 owner 的既有分组下标 */
    let index = ownerIndex.get(item.owner);
    if (index === undefined) {
      index = groups.length;
      ownerIndex.set(item.owner, index);
      groups.push({ owner: item.owner, items: [] });
    }
    groups[index].items.push(item);
  }
  return { mode: 'byOwner', groups };
};

/** 新增扩展区块项构建器（首项带分隔线；sleep 文案按睡觉态切换） */
const EXTENDED_ITEMS: PetMenuItem[] = [
  { id: 'todos', label: '待办事项', separatedBefore: true },
  { id: 'sleep', label: '睡觉' },
  { id: 'home', label: '回到原位' },
  { id: 'manage', label: '宠物管理' },
];

/** 扩展区块实例构建（按睡觉态切换 sleep 文案） */
const buildExtendedBlock = (sleeping: boolean): PetMenuItem[] =>
  EXTENDED_ITEMS.map((ext) =>
    ext.id === 'sleep' ? { ...ext, label: sleeping ? '起来' : '睡觉' } : { ...ext },
  );

/** 启用态天气/余额/对话标准项构建 */
const buildWeatherItem = (): PetMenuItem => ({ id: 'weather', label: '查询天气' });
const buildBalanceItem = (): PetMenuItem => ({ id: 'balance', label: '查看余额' });
const buildChatItem = (): PetMenuItem => ({ id: 'chat', label: '对话' });

/**
 * 菜单合并：占位天气/余额替换为启用态标准项 + 对话项插在余额之后 + 扩展区块插入 settings 之前。
 *
 * 占位判定：id 命中 weather/balance 且 disabled=true（既有基线的占位形态），
 * 启用态项（Task 12/13 已接管）不覆盖；列表缺天气/余额时补插启用态标准项；
 * 对话项（id: chat）按幂等插在余额之后（已存在则不重复插入）；
 * 扩展区块幂等：已存在 todos/sleep/home/manage 任一项时跳过插入（同 id 替换原位语义），
 * 更多入口按 id 幂等（已存在则不重复插入）。
 */
export const mergePetMenuItems = (
  items: PetMenuItem[],
  sleeping: boolean,
  hasThirdParty: boolean,
): PetMenuItem[] => {
  /** 输出列表 */
  const merged: PetMenuItem[] = [];
  /** 扩展区块是否已插入 */
  let inserted = false;
  /** 天气项是否已存在 */
  let weatherSeen = false;
  /** 余额项是否已存在 */
  let balanceSeen = false;
  /** 对话项是否已存在 */
  let chatSeen = false;
  /** 入参已存在的扩展区块 id 集合（todos/sleep/home/manage 幂等判定） */
  const existingExtended = new Set(
    items
      .map((item) => item.id)
      .filter((id): id is PetMenuActionId => PET_MENU_EXTENDED_ID_SET.has(id)),
  );
  /** 入参是否已含对话项（已含则原位保留，不再补插） */
  const hasChatItem = items.some((item) => item.id === 'chat');
  for (const item of items) {
    // 占位天气/余额替换为启用态标准项（标签同步更新）
    if (item.disabled && (item.id === 'weather' || item.id === 'balance')) {
      merged.push(item.id === 'weather' ? buildWeatherItem() : buildBalanceItem());
      if (item.id === 'weather') {
        weatherSeen = true;
      } else {
        balanceSeen = true;
        // 对话项紧跟余额之后（占位余额替换同样补插，保证入口可达）
        if (!chatSeen && !hasChatItem) {
          merged.push(buildChatItem());
          chatSeen = true;
        }
      }
      continue;
    }
    if (item.id === 'weather') {
      weatherSeen = true;
    }
    if (item.id === 'balance') {
      balanceSeen = true;
      merged.push(item);
      // 对话项紧跟余额之后（入参无对话项时补插，保证入口可达）
      if (!chatSeen && !hasChatItem) {
        merged.push(buildChatItem());
        chatSeen = true;
      }
      continue;
    }
    if (item.id === 'chat') {
      chatSeen = true;
    }
    if (item.id === 'chat' || item.id === 'weather') {
      merged.push(item);
      continue;
    }
    // 扩展区块首个插入点：settings 之前（缺天气/余额/对话时一并补插；已存在扩展项时整块跳过）
    if (!inserted && item.id === 'settings') {
      if (!weatherSeen) {
        merged.push(buildWeatherItem());
        weatherSeen = true;
      }
      if (!balanceSeen) {
        merged.push(buildBalanceItem());
        balanceSeen = true;
      }
      if (!chatSeen) {
        if (!hasChatItem) {
          merged.push(buildChatItem());
        }
        chatSeen = true;
      }
      if (existingExtended.size === 0) {
        merged.push(...buildExtendedBlock(sleeping));
        inserted = true;
      }
    }
    merged.push(item);
  }
  // 无 settings 项的列表：补插缺失项并按幂等规则追加扩展区块至尾部
  if (!inserted) {
    if (!weatherSeen) {
      merged.push(buildWeatherItem());
    }
    if (!balanceSeen) {
      merged.push(buildBalanceItem());
    }
    if (!chatSeen && !hasChatItem) {
      merged.push(buildChatItem());
    }
    if (existingExtended.size === 0) {
      merged.push(...buildExtendedBlock(sleeping));
    }
  }
  // 「碎碎念」入口紧跟在对话项之后（幂等：已存在则原位保留，不重复插入）
  if (!merged.some((item) => item.id === 'whisper')) {
    /** 对话项下标（无对话项时追加尾部） */
    const chatAt = merged.findIndex((item) => item.id === 'chat');
    const insertWhisperAt = chatAt >= 0 ? chatAt + 1 : merged.length;
    merged.splice(insertWhisperAt, 0, { id: 'whisper', label: '碎碎念' });
  }
  // 「更多」入口（有第三方项时插在 manage 之后 settings 之前；按 id 幂等不重复插入）
  if (hasThirdParty) {
    /** manage 下标（无 manage 时兜底追加尾部） */
    const anchor = merged.findIndex((item) => item.id === 'manage');
    const insertAt = anchor >= 0 ? anchor + 1 : merged.length;
    if (!merged.some((item) => item.id === 'more')) {
      merged.splice(insertAt, 0, { id: 'more', label: '更多', separatedBefore: true });
    }
  }
  return merged;
};
