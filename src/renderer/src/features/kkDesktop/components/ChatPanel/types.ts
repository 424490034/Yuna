/**
 * ChatPanel 类型契约：宠物视图、轮次、残留明细与破坏性操作类别。
 */
import type { PetChatMessage } from '../WhalePet/hooks/petChatModel';

/** 对话面板宠物视图（标签切换与历史归属） */
export interface ChatPanelPetView {
  /** 实例 id */
  id: string;
  /** 标签展示名 */
  label: string;
  /** 素材包根（配图/人设/头像按包取） */
  packRoot: string;
  /** 实例级人设（空则回落包级/默认） */
  whisperPrompt?: string;
}

/** 一轮对话（user+assistant 共享 ts） */
export interface ChatPanelRound {
  /** 轮次时间戳 */
  ts: number;
  /** 用户消息 */
  user?: PetChatMessage;
  /** 助手消息 */
  assistant?: PetChatMessage;
}

/** 需要二次确认的破坏性操作 */
export type ChatPanelConfirmKind = 'delete-selected' | 'clear-all' | 'clear-orphans';

/** 已删宠物残留历史（实例 id + 消息条数） */
export interface ChatPanelOrphan {
  /** 实例 id */
  petId: string;
  /** 消息条数 */
  messages: number;
}

/** 朗读阶段（贴时间行的喇叭按钮状态） */
export type ChatPanelSpeakPhase = 'idle' | 'loading' | 'playing' | 'failed';

/** 正在朗读的轮 */
export interface ChatPanelSpeaking {
  /** 轮 ts */
  ts: number;
  /** 阶段 */
  phase: ChatPanelSpeakPhase;
}

/** 历史数据控制器 */
export interface ChatPanelHistoryController {
  /** 全部轮次 */
  rounds: ChatPanelRound[];
  /** 当前展示轮次 */
  visibleRounds: ChatPanelRound[];
  /** 是否还有更早轮次 */
  hasOlder: boolean;
  /** 加载更早 */
  showOlder: () => void;
  /** 放出全部轮次（记忆线定位用） */
  showAll: () => void;
  /** 读取中 */
  loading: boolean;
  /** 错误 */
  error: string;
  /** 刷新历史 */
  refresh: () => void;
  /** 已勾选轮 ts */
  selected: number[];
  /** 多选模式 */
  selecting: boolean;
  /** 切换多选 */
  toggleSelecting: () => void;
  /** 勾选切换 */
  toggleRound: (ts: number) => void;
  /** 请求确认 */
  ask: (kind: ChatPanelConfirmKind) => void;
  /** 取消确认 */
  cancelAsk: () => void;
  /** 待确认操作 */
  pending: ChatPanelConfirmKind | null;
  /** 确认执行 */
  confirmAsk: () => void;
  /** 残留实例明细 */
  orphans: ChatPanelOrphan[];
  /** 记忆分界线下标 */
  memoryLineIndex: number | null;
}
