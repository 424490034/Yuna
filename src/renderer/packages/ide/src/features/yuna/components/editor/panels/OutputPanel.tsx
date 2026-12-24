/**
 * OutputPanel — 底部面板「输出」视图（通道下拉 + 内容预览）。
 *
 * 官方语义（outputView.ts）：通道下拉切换（selector）+ 单通道内容视图 + 自动滚动到底部；
 * 通道来源：IdeOutputService 注册表（内置 + 扩展通道合并），内容读同口径通道缓冲。
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getOutputChannelBufferRegistry } from '../../../../../../../agent-chat/src/utils/outputChannelRegistry';
import { getIdeOutputService, installIdeOutputService } from '../../../../../../../agent-chat/src/extensions/extOutputServiceOverride';
import { registerBuiltinOutputChannels } from '../../../../../../../agent-chat/src/extensions/extOutputChannels';
import type { IdeOutputService } from '../../../../../../../agent-chat/src/extensions/extOutputServiceOverride';
import type { YunaOutputChannelDescriptor } from '../../../../../../../agent-chat/src/utils/outputChannelRegistry';

/** 输出面板入参 */
export interface OutputPanelProps {
  /** 文案函数 */
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** 确保输出服务已装配（面板先于扩展宿主装配时的兜底；幂等） */
function ensureOutputService(): IdeOutputService {
  const service = installIdeOutputService();
  registerBuiltinOutputChannels();
  return service;
}

/** 通道列表结构版本号（注册/移除推进，驱动通道列表重渲） */
let channelListVersion = 0;

/** 订阅通道结构变化（输出服务事件驱动通道下拉刷新） */
function subscribeChannelList(onChange: () => void): () => void {
  const service = ensureOutputService();
  const bump = (): void => {
    channelListVersion += 1;
    onChange();
  };
  const offRegister = service.onDidRegisterChannel(bump);
  const offUnregister = service.onDidUnregisterChannel(bump);
  return () => {
    offRegister.dispose();
    offUnregister.dispose();
  };
}

/** 读取通道列表快照（服务描述序 + 版本号） */
function getChannelsSnapshot(): string {
  const ids = readChannelDescriptors()
    .map((channel) => channel.id)
    .join('\u0000');
  return `${channelListVersion}\u0000${ids}`;
}

/** 读取通道描述（内置 + 扩展通道经输出服务合并） */
function readChannelDescriptors(): YunaOutputChannelDescriptor[] {
  return ensureOutputService().getChannelDescriptors();
}

/** 输出面板（通道下拉 + 内容 + 自动滚动；内容变更事件驱动刷新） */
export const OutputPanel = memo(function OutputPanel({ t }: OutputPanelProps) {
  // 通道列表快照（注册/移除时更新）
  const channelsSnapshot = useSyncExternalStore(subscribeChannelList, getChannelsSnapshot, () => '0');
  // 活动通道 id
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  // 内容刷新序（活动通道 append/clear 推进）
  const [contentTick, setContentTick] = useState(0);
  // 自动滚动容器引用
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // 通道描述列表
  const channels = useMemo(() => {
    void channelsSnapshot;
    return readChannelDescriptors();
  }, [channelsSnapshot]);

  // 服务侧选择联动（扩展 channel.show() → $reveal → showChannel 时切换内容）
  useEffect(() => {
    const service = getIdeOutputService();
    if (!service) {
      return;
    }
    const offSelect = service.onDidChangeActiveOutputChannel((channel) => {
      setActiveChannelId(channel ? channel.id : null);
    });
    return () => offSelect.dispose();
  }, []);

  // 活动通道兜底：服务活动通道优先，其次首个通道
  useEffect(() => {
    if (channels.length === 0) {
      setActiveChannelId(null);
      return;
    }
    const activeId = getIdeOutputService()?.getActiveChannel()?.id ?? null;
    if (activeId && channels.some((c) => c.id === activeId)) {
      setActiveChannelId(activeId);
      return;
    }
    if (!activeChannelId || !channels.some((c) => c.id === activeChannelId)) {
      setActiveChannelId(channels[0].id);
    }
  }, [channels, activeChannelId]);

  // 通道激活：同步给输出服务（官方活动通道事件驱动扩展侧可见性与增量拉取）
  useEffect(() => {
    if (activeChannelId) {
      getIdeOutputService()?.setActiveChannel(activeChannelId);
    }
  }, [activeChannelId]);

  // 活动通道内容订阅（append/clear 事件驱动，与官方通道内容事件语义一致）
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

  /** 切换通道（先落活动通道再切内容） */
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
