/**
 * ChatPanel — 桌宠完整对话面板（标签 / 历史轮次 / 带图回复 / 一体化输入区）。
 *
 * 结构与尺寸按对话面板规格实现；装载与主进程 chat 面板铺放模式配合；
 * 发送/回复复用全局对话内核事件总线，历史读写复用 petChatMemory RPC。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Theme } from '../../../../consts/theme';
import { YunaScope } from '../../../ai/yunaScope/YunaScope';
import { useAppColorScheme } from '../../hooks/useAppColorScheme';
import { useIdeVoiceSpeak } from '../../../../apis/ai/ideVoice';
import { usePetApi } from '../WhalePet/hooks/usePetApi';
import { resolvePetPersona } from '../WhalePet/hooks/petChatModel';
import { resolvePackAvatarUrl } from '../WhalePet/hooks/packRegistry';
import { resolvePetAssetUrl } from '../WhalePet/utils/assetUrl';
import { ChatList } from './components/ChatList';
import { ChatComposer } from './components/ChatComposer';
import { ChatPanelChrome } from './components/ChatPanelChrome';
import { useChatPanelComposer } from './hooks/useChatPanelComposer';
import { useChatPanelHistory } from './hooks/useChatPanelHistory';
import type { ChatPanelPetView, ChatPanelSpeaking } from './types';
import { ErrorRow, Hint, Lightbox, LightboxImage, PanelShell } from './chatPanel.styles';

/** 组件入参 */
export interface ChatPanelProps {
  /** 是否打开 */
  open: boolean;
  /** 面板窗口内左上角坐标 */
  x: number;
  /** 面板窗口内左上角坐标 */
  y: number;
  /** 可对话宠物视图 */
  petViews: ChatPanelPetView[];
  /** 打开时归属实例 */
  initialPetId: string;
  /** 存活实例 id（残留清理） */
  alivePetIds: string[];
  /** 上下文记忆轮数 */
  memoryRounds?: number;
  /** 实例 → 包级人设 */
  packPersonas: Record<string, string>;
  /** 语音总门禁（关闭时朗读静默） */
  voiceEnabled: boolean;
  /** 关闭面板（保留给外部调用，面板内不放置关闭按钮） */
  onClose?: () => void;
}

/** 桌宠对话面板 */
export const ChatPanel: React.FC<ChatPanelProps> = ({
  open,
  x,
  y,
  petViews,
  initialPetId,
  alivePetIds,
  memoryRounds,
  packPersonas,
  voiceEnabled,
}) => {
  /** 当前对话实例 */
  const [petId, setPetId] = useState(initialPetId);
  /** 图片放大地址 */
  const [previewUrl, setPreviewUrl] = useState('');
  /** 正在朗读的轮与阶段 */
  const [speaking, setSpeaking] = useState<ChatPanelSpeaking | null>(null);
  /** 人设卷帘展开 */
  const [personaOpen, setPersonaOpen] = useState(false);
  /** 记忆线待滚动标记 */
  const [pendingJump, setPendingJump] = useState(false);
  /** 记忆分界线引用 */
  const memoryLineRef = useRef<HTMLDivElement | null>(null);
  /** 朗读调用 */
  const [, speak] = useIdeVoiceSpeak();
  /** 进程内能力（动作重演） */
  const petApi = usePetApi();
  /** 当前 IDE 明暗主题（面板令牌随应用切换，不强制深色） */
  const scheme = useAppColorScheme();
  /** 面板作用域主题（Light → Theme.White） */
  const yunaTheme = scheme === 'dark' ? Theme.Dark : Theme.White;

  /** 打开或归属实例变化时同步选中（并校正到存活实例） */
  useEffect(() => {
    if (!open) {
      return;
    }
    const exists = petViews.some((pet) => pet.id === petId);
    if (!exists) {
      setPetId(petViews.some((pet) => pet.id === initialPetId) ? initialPetId : petViews[0]?.id ?? 'main');
      return;
    }
    if (initialPetId && initialPetId !== petId && petViews.some((pet) => pet.id === initialPetId)) {
      setPetId(initialPetId);
    }
    // info 仅在打开/实例集合/归属实例变化时校正，避免用户切标签后被重置
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPetId, petViews]);

  /** 当前宠物视图 */
  const currentPet = useMemo(
    () => petViews.find((pet) => pet.id === petId) ?? petViews[0] ?? null,
    [petViews, petId],
  );
  /** 当前实例素材包根 */
  const packRoot = currentPet?.packRoot ?? 'main';
  /** 当前实例人设（实例级 → 包级 → 默认） */
  const persona = useMemo(
    () =>
      resolvePetPersona({
        instance: currentPet?.whisperPrompt,
        pack: packPersonas[currentPet?.id ?? ''] ?? '',
      }),
    [currentPet, packPersonas],
  );
  /** 宠物头像（包内有头像取图，否则内置兜底） */
  const avatarSrc = useMemo(() => {
    const relative = resolvePackAvatarUrl(packRoot);
    return relative ? resolvePetAssetUrl(relative) : undefined;
  }, [packRoot]);

  /** 历史数据 */
  const history = useChatPanelHistory({ petId, alivePetIds, open, memoryRounds });
  /** 输入编排（成功后刷新历史） */
  const composer = useChatPanelComposer({ petId, open, onSent: history.refresh });

  /** 切换标签 */
  const handlePickPet = useCallback((nextId: string) => {
    setPetId(nextId);
    setPersonaOpen(false);
  }, []);

  /** 朗读一轮（loading → playing → idle；失败可重试） */
  const handleSpeak = useCallback(
    (ts: number, text: string) => {
      if (!voiceEnabled || !text.trim()) {
        return;
      }
      setSpeaking({ ts, phase: 'loading' });
      void speak({ data: { text, entry: 'pet', awaitCompletion: true } })
        .then((response) => {
          if (response?.data?.ok) {
            setSpeaking({ ts, phase: 'playing' });
            window.setTimeout(() => {
              setSpeaking((prev) =>
                prev && prev.ts === ts && prev.phase === 'playing' ? null : prev,
              );
            }, 1200);
            return;
          }
          setSpeaking({ ts, phase: 'failed' });
        })
        .catch(() => setSpeaking({ ts, phase: 'failed' }));
    },
    [voiceEnabled, speak],
  );

  /** 重演一轮动作 */
  const handlePlayAction = useCallback(
    (name: string) => {
      if (name) {
        petApi.anim(petId, name);
      }
    },
    [petApi, petId],
  );

  /** 记忆线定位：放出全部轮次后滚动到分界线 */
  const handleJumpMemory = useCallback(() => {
    history.showAll();
    setPendingJump(true);
  }, [history]);

  /** 放出全部轮次后滚动分界线 */
  useEffect(() => {
    if (!pendingJump) {
      return;
    }
    const element = memoryLineRef.current;
    if (element) {
      element.scrollIntoView({ block: 'center' });
      setPendingJump(false);
    }
  }, [pendingJump, history.visibleRounds]);

  /** 确认条文案（含数量与不可恢复提示） */
  const confirmText =
    history.pending === 'delete-selected'
      ? `删除选中的这几轮对话？（${history.selected.length} 轮）删了找不回来。`
      : history.pending === 'clear-all'
        ? '清空这只宠物的全部对话历史？删了找不回来。'
        : `清理已删除宠物的残留历史？（${history.orphans.length} 只）删了找不回来。`;

  if (!open) {
    return null;
  }

  return (
    // info YunaScope 提供 --void-* 令牌作用域；主题随 IDE 明暗切换（不强制深色）
    <YunaScope theme={yunaTheme}>
      <PanelShell $x={x} $y={y} data-pet-hit data-chat-panel>
        <ChatPanelChrome
          petViews={petViews}
          petId={petId}
          onPickPet={handlePickPet}
          orphans={history.orphans}
          onClearOrphans={() => history.ask('clear-orphans')}
          selecting={history.selecting}
          selectedCount={history.selected.length}
          onToggleSelecting={history.toggleSelecting}
          onAskDelete={() => history.ask('delete-selected')}
          onAskClearAll={() => history.ask('clear-all')}
          hasMemoryLine={history.memoryLineIndex !== null}
          onJumpMemory={handleJumpMemory}
          onRefresh={history.refresh}
          personaOpen={personaOpen}
          onTogglePersona={() => setPersonaOpen((prev) => !prev)}
          persona={persona}
          pending={history.pending}
          confirmText={confirmText}
          onCancelAsk={history.cancelAsk}
          onConfirmAsk={history.confirmAsk}
        />

        {history.error ? <ErrorRow>{history.error}</ErrorRow> : null}

        <ChatList
          rounds={history.rounds}
          visibleRounds={history.visibleRounds}
          hasOlder={history.hasOlder}
          onShowOlder={history.showOlder}
          loading={history.loading}
          memoryLineIndex={history.memoryLineIndex}
          memoryRounds={memoryRounds}
          memoryLineRef={memoryLineRef}
          selecting={history.selecting}
          selected={history.selected}
          onToggleSelect={history.toggleRound}
          packRoot={packRoot}
          avatarSrc={avatarSrc}
          onOpenImage={setPreviewUrl}
          onSpeak={handleSpeak}
          onPlayAction={handlePlayAction}
          speaking={speaking}
        />

        {composer.error ? <ErrorRow>{composer.error}</ErrorRow> : null}
        {!composer.error && composer.hint ? <Hint>{composer.hint}</Hint> : null}

        <ChatComposer composer={composer} />

        {previewUrl ? (
          <Lightbox onClick={() => setPreviewUrl('')}>
            <LightboxImage src={previewUrl} alt="对话图片" />
          </Lightbox>
        ) : null}
      </PanelShell>
    </YunaScope>
  );
};
