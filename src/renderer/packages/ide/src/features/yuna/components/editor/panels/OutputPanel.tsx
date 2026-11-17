/**
 * OutputPanel — 底部面板「输出」视图（通道下拉 + 内容预览）。
 *
 * 官方语义（outputView.ts）：通道下拉切换（selector）+ 单通道内容视图 + 自动滚动到底部；
 * 通道来源：outputChannelBufferRegistry（IDE 内置通道 + 扩展 createOutputChannel 落点）。
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getOutputChannelBufferRegistry } from '../../../utils/outputChannelRegistry';

/** 输出面板入参 */
export interface OutputPanelProps {
  /** 文案函数 */
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** 注册表结构版本号（通道注册/移除推进，驱动通道列表重渲） */
let registryVersion = 0;

/** 订阅注册表结构变化 */
function subscribeRegistry(onChange: () => void): () => void {
  const registry = getOutputChannelBufferRegistry();
  const offRegister = registry.onDidRegisterChannel(() => {
    registryVersion += 1;
    onChange();
  });
  const offRemove = registry.onDidRemoveChannel(() => {
    registryVersion += 1;
    onChange();
  });
  return () => {
    offRegister();
    offRemove();
  };
}

/** 读取通道列表快照（id 序列 + 版本） */
function getChannelsSnapshot(): string {
  const ids = getOutputChannelBufferRegistry()
    .getChannels()
    .map((c) => c.id)
    .join('\u0000');
  return `${registryVersion}\u0000${ids}`;
}

/** 输出面板（通道下拉 + 内容 + 自动滚动；append 事件驱动刷新） */
export const OutputPanel = memo(function OutputPanel({ t }: OutputPanelProps) {
  // 通道列表快照（注册/移除时更新）
  const channelsSnapshot = useSyncExternalStore(subscribeRegistry, getChannelsSnapshot, () => '0');
  // 活动通道 id
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  // 内容刷新序（活动通道 append/clear 推进）
  const [contentTick, setContentTick] = useState(0);
  // 自动滚动容器引用
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // 通道描述列表
  const channels = useMemo(() => {
    void channelsSnapshot;
    return getOutputChannelBufferRegistry().getChannels();
  }, [channelsSnapshot]);

  // 活动通道兜底：未选或被移除时取第一个通道
  useEffect(() => {
    if (channels.length === 0) {
      setActiveChannelId(null);
      return;
    }
    if (!activeChannelId || !channels.some((c) => c.id === activeChannelId)) {
      setActiveChannelId(channels[0].id);
    }
  }, [channels, activeChannelId]);

  // 活动通道内容订阅（append/clear 事件驱动，与官方 onDidAppendChannel 语义一致）
  useEffect(() => {
    if (!activeChannelId) {
      return;
    }
    const buffer = getOutputChannelBufferRegistry().getChannelBuffer(activeChannelId);
    if (!buffer) {
      return;
    }
    return buffer.onDidChange(() => setContentTick((n) => n + 1));
  }, [activeChannelId]);

  // 内容变化后自动滚动到底部（官方 outputView 自动跟随语义）
  useEffect(() => {
    void contentTick;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [contentTick, activeChannelId]);

  /** 切换通道 */
  const selectChannel = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    setActiveChannelId(event.target.value);
  }, []);

  // 活动通道全文
  const content = useMemo(() => {
    void contentTick;
    if (!activeChannelId) {
      return '';
    }
    return getOutputChannelBufferRegistry().getChannelBuffer(activeChannelId)?.getValue() ?? '';
  }, [activeChannelId, contentTick]);

  return (
    <div className="ref-panel-output">
      <div className="ref-panel-output-toolbar">
        <select
          className="ref-panel-output-channel-select"
          aria-label={t('app.outputChannelSelect')}
          value={activeChannelId ?? ''}
          onChange={selectChannel}
        >
          {channels.length === 0 ? <option value="">{t('app.outputNoChannels')}</option> : null}
          {channels.map((channel) => (
            <option key={channel.id} value={channel.id}>
              {channel.label}
            </option>
          ))}
        </select>
      </div>
      <div className="ref-panel-output-content" ref={scrollRef}>
        {content.length === 0 ? (
          <div className="ref-panel-output-empty">{t('app.outputEmpty')}</div>
        ) : (
          <pre className="ref-panel-output-text">{content}</pre>
        )}
      </div>
    </div>
  );
});
