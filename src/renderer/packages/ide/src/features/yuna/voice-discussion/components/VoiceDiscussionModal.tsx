/**
 * 语音讨论模态：EditorThemeModal 壳（挂 #root）+ 引导页 / 讨论窗切换 + 最小化胶囊。
 * 消费 useDiscussionClient 全量状态与指令；brief-ready 自动通知父级并关窗（Brief 卡由父级挂载点展示）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesignBrief, DiscussionDepth } from '../../../../../../../../shared/ide/discussionSettings';
import { EditorThemeModal } from '../../components/common/editorThemeModal.styles';
import { useDiscussionClient } from '../hooks/useDiscussionClient';
import { useDiscussionFiles } from '../hooks/useDiscussionFiles';
import { DepthMenu } from './DepthMenu';
import { GuideScreen } from './GuideScreen';
import { MiniPill } from './MiniPill';
import { RailBar } from './RailBar';
import { SubtitleFlow } from './SubtitleFlow';
import { VoiceControls } from './VoiceControls';
import { VoiceStage } from './VoiceStage';
import { VoiceTopBar } from './VoiceTopBar';

/** 附件错误自动清除间隔（毫秒，与客户端错误提示节奏一致） */
const ATTACH_ERROR_CLEAR_MS = 3000;

/** 模态入参 */
export interface VoiceDiscussionModalProps {
  /** 是否展示 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** brief-ready 回调（父级负责展示 Brief 卡） */
  onBriefReady?: (brief: DesignBrief) => void;
  /** 打开即跳过引导页直接恢复会话（继续讨论入口；resume 失败回退引导页） */
  initialResume?: boolean;
}

/** 语音讨论模态组件 */
export function VoiceDiscussionModal({
  open,
  onClose,
  onBriefReady,
  initialResume = false,
}: VoiceDiscussionModalProps) {
  const client = useDiscussionClient();
  /** 引导已读（null=读取中） */
  const [guideSeen, setGuideSeen] = useState<boolean | null>(null);
  /** 字幕开关（默认开） */
  const [subtitleOn, setSubtitleOn] = useState(true);
  /** 深度菜单开合 */
  const [depthMenuOpen, setDepthMenuOpen] = useState(false);
  /** pending 定位请求计数（restore 命中 pending 时 +1） */
  const [scrollPendingTick, setScrollPendingTick] = useState(0);
  /** 附件错误提示（与 client.error 红条共用展示位） */
  const [attachError, setAttachError] = useState<string | null>(null);
  /** 开始讨论进行中（client.start 异步期间防双击重开） */
  const [starting, setStarting] = useState(false);
  /** brief-ready 已通知标记（防重复触发） */
  const briefNotifiedRef = useRef(false);
  /** initialResume 已执行标记（防重复 resume） */
  const initialResumeDoneRef = useRef(false);
  /** 附件错误清除定时器 */
  const attachErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 上一轮 open 值镜像（检测 false→true 重开沿） */
  const prevOpenRef = useRef(open);

  // info 模态长驻恒挂载：open false→true 重开时重置一次性守卫 ref，保证第二轮讨论 brief-ready 仍回调、initialResume 仍执行
  useEffect(() => {
    if (prevOpenRef.current === false && open === true) {
      briefNotifiedRef.current = false;
      initialResumeDoneRef.current = false;
    }
    prevOpenRef.current = open;
  }, [open]);

  // info 挂载读取引导已读标记：settings:get 读 discussionVoice.guideSeen，读不到默认未读显示引导页
  useEffect(() => {
    let cancelled = false;
    const shell = window.yunaShell;
    if (!shell) {
      setGuideSeen(false);
      return undefined;
    }
    shell
      .invoke('settings:get')
      .then((raw) => {
        if (cancelled) {
          return;
        }
        const settings = raw as { discussionVoice?: { guideSeen?: boolean } } | null;
        setGuideSeen(Boolean(settings?.discussionVoice?.guideSeen));
      })
      .catch(() => {
        if (!cancelled) {
          setGuideSeen(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // info initialResume：打开即跳过引导页直接恢复活跃会话（继续讨论入口）；失败回退引导页兜底
  useEffect(() => {
    if (!initialResume || guideSeen === null) {
      return;
    }
    if (initialResumeDoneRef.current) {
      return;
    }
    initialResumeDoneRef.current = true;
    setGuideSeen(true);
    void client.resume().then((resumed) => {
      if (!resumed) {
        setGuideSeen(false);
      }
    });
  }, [initialResume, guideSeen, client]);

  // info brief-ready：通知父级 Brief → 关全会话状态 → 关窗（ref 防重复）
  useEffect(() => {
    if (client.phase === 'brief-ready' && client.brief && !briefNotifiedRef.current) {
      briefNotifiedRef.current = true;
      onBriefReady?.(client.brief);
      client.close();
      onClose();
    }
  }, [client, onBriefReady, onClose]);

  // info 卸载清理附件错误定时器
  useEffect(() => {
    return () => {
      if (attachErrorTimerRef.current) {
        clearTimeout(attachErrorTimerRef.current);
        attachErrorTimerRef.current = null;
      }
    };
  }, []);

  /** 附件错误提示（3s 自动清除） */
  const showAttachError = useCallback((message: string): void => {
    setAttachError(message);
    if (attachErrorTimerRef.current) {
      clearTimeout(attachErrorTimerRef.current);
    }
    attachErrorTimerRef.current = setTimeout(() => {
      attachErrorTimerRef.current = null;
      setAttachError(null);
    }, ATTACH_ERROR_CLEAR_MS);
  }, []);

  /** 附件读取 hook（读文本 → sendAttachment 上行；uploading 供附件按钮 loading） */
  const { handleFile, uploading } = useDiscussionFiles({
    sendAttachment: client.sendAttachment,
    showError: showAttachError,
  });

  /** 开始讨论：写引导已读标记（无 shell 跳过标记）+ 启动会话；starting 期间按钮 loading 防重，成功后切讨论窗 */
  const handleStart = useCallback((): void => {
    if (starting) {
      return;
    }
    setStarting(true);
    const shell = window.yunaShell;
    if (shell) {
      void shell.invoke('settings:set', { discussionVoice: { guideSeen: true } }).catch(() => undefined);
    }
    void client
      .start()
      .then(() => {
        setGuideSeen(true);
      })
      .catch(() => undefined)
      .finally(() => {
        setStarting(false);
      });
  }, [client, starting]);

  /** 字幕开关切换 */
  const handleToggleSubtitle = useCallback((): void => {
    setSubtitleOn((v) => !v);
  }, []);

  /** 深度菜单开合 */
  const handleToggleDepthMenu = useCallback((): void => {
    setDepthMenuOpen((v) => !v);
  }, []);

  /** 深度选中：关菜单并 POST setDepth（无需确认） */
  const handleDepthSelect = useCallback(
    (depth: DiscussionDepth): void => {
      setDepthMenuOpen(false);
      void client.setDepth(depth);
    },
    [client],
  );

  /** 最小化胶囊点击：还原窗口；存在 pending 时请求字幕流滚动定位到 PendingCard */
  const handleRestore = useCallback((): void => {
    const hasPending = client.restore();
    if (hasPending) {
      setScrollPendingTick((v) => v + 1);
    }
  }, [client]);

  /** 展示错误（客户端错误优先，附件错误兜底） */
  const showError = client.error ?? attachError;
  /** 当前深度（快照缺省 2） */
  const depth = client.snapshot?.depth ?? 2;

  // info 最小化渲染底部胶囊（窗口隐藏）
  if (client.minimized) {
    return <MiniPill elapsedSec={client.elapsedSec} hasPending={client.pending !== null} onClick={handleRestore} />;
  }

  return (
    <EditorThemeModal open={open} footer={null} closable={false} centered width={760}>
      {guideSeen === null ? (
        <div className="ref-vc-loading" />
      ) : !guideSeen ? (
        <GuideScreen onClose={onClose} onStart={handleStart} starting={starting} />
      ) : (
        <div className="ref-vc-modal">
          <VoiceTopBar
            elapsedSec={client.elapsedSec}
            subtitleOn={subtitleOn}
            onToggleSubtitle={handleToggleSubtitle}
            onToggleDepthMenu={handleToggleDepthMenu}
            onMinimize={client.minimize}
            onClose={onClose}
          />
          {showError && (
            <div className="ref-vc-error" role="alert">
              {showError}
            </div>
          )}
          <RailBar
            rail={client.rail}
            depth={depth}
            modelLabel={client.snapshot?.modelLabel ?? ''}
            pending={client.pending}
            onConfirmPending={client.confirmPending}
          />
          {subtitleOn ? (
            <SubtitleFlow
              messages={client.messages}
              streamingText={client.streamingText}
              phase={client.phase}
              speaking={client.speaking}
              progressSentenceId={client.progressSentenceId}
              pending={client.pending}
              scrollPendingTick={scrollPendingTick}
              onConfirmPending={client.confirmPending}
              onRetrySegment={client.retrySegment}
            />
          ) : (
            <VoiceStage phase={client.phase} speaking={client.speaking} />
          )}
          <VoiceControls
            muted={client.muted}
            converging={client.phase === 'converging'}
            uploading={uploading}
            onToggleMuted={() => void client.setMuted(!client.muted)}
            onEnd={() => void client.end()}
            onAttachFile={handleFile}
          />
          {depthMenuOpen && (
            <DepthMenu depth={depth} onSelect={handleDepthSelect} onDismiss={() => setDepthMenuOpen(false)} />
          )}
        </div>
      )}
    </EditorThemeModal>
  );
}
