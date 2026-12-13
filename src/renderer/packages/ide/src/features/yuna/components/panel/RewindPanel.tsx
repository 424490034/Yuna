/**
 * 回退面板：会话分支树浮层，支持按项回退、分支计数、Alt+B 切换图/列表。
 * 分支图数据来自当前线程会话条目；缺失时回落为已落库消息的线性链。
 */
import { useCallback, useMemo } from 'react';
import type { TFunction } from '../../i18n';
import { isAsideChatMessage, type ChatMessage } from '../../types/threadTypes';
import type { SessionGraphPayload } from '../../types/sessionGraphTypes';
import { layoutSessionGraph } from '../../utils/sessionGraphLayout';
import { linearGraphFromMessages } from '../../utils/sessionGraphFallback';
import { SessionGraphPanel } from './sessionGraph/SessionGraphPanel';

/** 组件参数 */
export interface RewindPanelProps {
  /** 当前展示消息 */
  messages: readonly ChatMessage[];
  /** 初始定位消息下标 */
  startIndex: number;
  /** 翻译函数 */
  t: TFunction;
  /** 落库中 */
  busy?: boolean;
  /** 线程分支图投影（缺省时按消息构造线性链） */
  graph?: SessionGraphPayload | null;
  /** 分支图读取中 */
  graphLoading?: boolean;
  /** 确认回退到指定消息（index 为 -1 时以 messageId 定位侧分支条目） */
  onConfirm: (index: number, messageId?: string) => void;
  /** 取消 */
  onCancel: () => void;
}

/** 回退面板 */
export function RewindPanel({
  messages,
  startIndex,
  t,
  busy = false,
  graph = null,
  graphLoading = false,
  onConfirm,
  onCancel,
}: RewindPanelProps) {
  // info 分支图缺失时用已落库普通消息构造线性链（旁注卡片不参与回退）
  const fallbackMessages = useMemo(
    () =>
      messages.filter(
        (message) => Boolean(message.id) && message.display !== false && !isAsideChatMessage(message)
      ),
    [messages]
  );
  const payload = useMemo<SessionGraphPayload>(
    () =>
      graph && graph.nodes.length > 0 ? graph : linearGraphFromMessages(fallbackMessages),
    [fallbackMessages, graph]
  );
  // info 当前展示消息 id → 下标映射（图节点命中时可直接定位）
  const messageIndexById = useMemo(() => {
    const map = new Map<string, number>();
    messages.forEach((message, index) => {
      if (message.id) {
        map.set(message.id, index);
      }
    });
    return map;
  }, [messages]);
  const layout = useMemo(
    () => layoutSessionGraph(payload, messageIndexById),
    [messageIndexById, payload]
  );
  // info 打开时定位的消息 id
  const startMessageId = startIndex >= 0 ? messages[startIndex]?.id : undefined;
  /** 确认回退：当前分支消息沿用下标语义，侧分支条目按下发 id */
  const handleConfirm = useCallback(
    (index: number, messageId: string) => {
      if (index >= 0) {
        onConfirm(index);
        return;
      }
      onConfirm(index, messageId);
    },
    [onConfirm]
  );
  return (
    <SessionGraphPanel
      layout={layout}
      startMessageId={startMessageId}
      t={t}
      busy={busy}
      loading={graphLoading}
      onConfirm={handleConfirm}
      onCancel={onCancel}
    />
  );
}
