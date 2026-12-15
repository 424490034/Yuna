/**
 * 语音讨论模态：EditorThemeModal 壳（挂 #root）+ 引导页 / 讨论窗切换 + 最小化胶囊。
 * 消费 useDiscussionClient 全量状态与指令；brief-ready 自动通知父级并关窗（Brief 卡由父级挂载点展示）；
 * resume 命中 brief-ready 会话时模态内嵌 Brief 卡（可注入 / 继续讨论回讨论窗）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Modal } from 'antd';
import type { DesignBrief, DiscussionDepth } from '../../../../../../../../shared/ide/discussionSettings';
import { EditorThemeModal } from '../../components/common/editorThemeModal.styles';
import { useI18n } from '../../i18n';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';
import { useDiscussionClient } from '../hooks/useDiscussionClient';
import { useDiscussionFiles } from '../hooks/useDiscussionFiles';
import { useDiscussionRemove } from '../hooks/useDiscussionRemove';
import { BriefCard } from './BriefCard';
import { DepthMenu } from './DepthMenu';
import { GuideScreen } from './GuideScreen';
import { MiniPill } from './MiniPill';
import { ModeratorRosterBar } from './ModeratorRosterBar';
import { RailBar } from './RailBar';
import { SubtitleFlow } from './SubtitleFlow';
import { VoiceControls } from './VoiceControls';
import { VoiceStage } from './VoiceStage';
import { VoiceTopBar } from './VoiceTopBar';

/** 附件错误自动清除间隔（毫秒，与客户端错误提示节奏一致） */
const ATTACH_ERROR_CLEAR_MS = 3000;

/** 确认框挂载容器：优先 IDE #root，测试环境回退 body */
function resolveConfirmContainer(): HTMLElement {
  try {
    return getYunaRootPopupContainer();
  } catch {
    return document.body;
  }
}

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
  /** Brief 卡确认注入入口（父级对话流发送；缺省时内嵌 Brief 卡不渲染注入按钮） */
  onSendText?: (text: string) => void | Promise<void>;
  /** 讨论被移除后的通知（父级清除对应线程的历史 Brief 卡；参数为讨论会话 id） */
  onDiscussionRemoved?: (sessionId: string) => void;
}

/** 语音讨论模态组件 */
export function VoiceDiscussionModal({
  open,
  onClose,
  onBriefReady,
  initialResume = false,
  onSendText,
  onDiscussionRemoved,
}: VoiceDiscussionModalProps) {
  const { t } = useI18n();
  const client = useDiscussionClient();
  /** 移除讨论 API（删除会话 + 检查点文件） */
  const removeDiscussion = useDiscussionRemove();
  /** 引导已读（null=读取中） */
  const [guideSeen, setGuideSeen] = useState<boolean | null>(null);
  /** 字幕开关（默认关，与顶栏 icon 态联动） */
  const [subtitleOn, setSubtitleOn] = useState(false);
  /** 深度菜单开合 */
  const [depthMenuOpen, setDepthMenuOpen] = useState(false);
  /** pending 定位请求计数（restore 命中 pending 时 +1） */
  const [scrollPendingTick, setScrollPendingTick] = useState(0);
  /** 附件错误提示（与 client.error 红条共用展示位） */
  const [attachError, setAttachError] = useState<string | null>(null);
  /** 开始讨论进行中（client.start 异步期间防双击重开） */
  const [starting, setStarting] = useState(false);
  /** resume 命中 brief-ready 会话（模态内嵌 Brief 卡视图，注入或继续讨论） */
  const [briefResumeView, setBriefResumeView] = useState(false);
  /** 结束二次确认弹窗开合 */
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  /** 发言即打断切换进行中（按钮 disabled 反馈） */
  const [interruptPending, setInterruptPending] = useState(false);
  /** 发言即打断切换进行中锁（同步防重复提交） */
  const interruptPendingRef = useRef(false);
  /** 「结束但不生成卡片」收尾进行中（按钮 loading + 防重复点击） */
  const [endFinishing, setEndFinishing] = useState(false);
  /** 「生成卡片并结束」进行中锁（同步防重复提交） */
  const generateEndingRef = useRef(false);
  /** 「结束但不生成卡片」进行中锁（同步防重） */
  const endFinishingRef = useRef(false);
  /** brief-ready 已通知标记（防重复触发） */
  const briefNotifiedRef = useRef(false);
  /** 本窗发起结束标记（end 收敛产的 brief 走自动通知父级路径；非本窗发起的 brief-ready 视为 resume 命中走内嵌卡） */
  const endFlowRef = useRef(false);
  /** X 关闭静音 Brief 通知标记（X 关闭触发的 end 收敛不再弹 Brief 卡，仅落盘） */
  const suppressBriefNotifyRef = useRef(false);
  /** initialResume 已执行标记（防重复 resume） */
  const initialResumeDoneRef = useRef(false);
  /** 直入自动 start 已执行标记（防重复开会话；start 失败复位允许引导页重试后再自动开） */
  const autoStartDoneRef = useRef(false);
  /** 附件错误清除定时器 */
  const attachErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 上一轮 open 值镜像（检测 false→true 重开沿与 true→false 关闭沿） */
  const prevOpenRef = useRef(open);

  // info 模态长驻恒挂载：open 边沿处理——重开沿重置一次性守卫 ref；关闭沿按阶段收口会话
  useEffect(() => {
    const prev = prevOpenRef.current;
    prevOpenRef.current = open;
    if (prev === false && open === true) {
      // info 重开沿：清除静音标记，第二轮讨论 brief-ready 恢复回调、initialResume 仍执行
      suppressBriefNotifyRef.current = false;
      briefNotifiedRef.current = false;
      initialResumeDoneRef.current = false;
      autoStartDoneRef.current = false;
      endFlowRef.current = false;
      setBriefResumeView(false);
      setEndConfirmOpen(false);
      setEndFinishing(false);
      endFinishingRef.current = false;
      // info 新建会话语义：清掉上一会话可能残留的核心状态/连接/播放，避免旧历史卡片直接进入新会话
      if (!initialResume) {
        client.close();
      }
      return;
    }
    // info 关闭沿（X）= 取消讨论：活跃讨论态（含 converging 收敛在途）走主进程 cancel 中止会话（不收敛不落盘不产卡），本地立即收尾；其余态直接清理
    if (prev === true && open === false) {
      setEndConfirmOpen(false);
      setEndFinishing(false);
      endFinishingRef.current = false;
      if (
        client.phase === 'listening' ||
        client.phase === 'finalizing' ||
        client.phase === 'agent-speaking' ||
        client.phase === 'converging'
      ) {
        suppressBriefNotifyRef.current = true;
        endFlowRef.current = true;
        void client.cancel();
        client.close();
      } else {
        client.close();
      }
    }
  }, [open, client, initialResume]);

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

  // info initialResume：打开即跳过引导页直接恢复活跃会话（继续讨论入口）；失败回退引导页兜底；
  // info I3：命中 brief-ready 会话时由 brief-ready 观察链切内嵌 Brief 卡视图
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

  // info guideSeen 直入自动开会话：跳过引导页进入讨论窗时 idle 态无会话（计时器/采音/SSE 全停），
  // info 打开时自动 start 新会话拉起全链路；失败回退引导页（下次点开始讨论走手动路径）；brief-ready 内嵌视图不触发
  useEffect(() => {
    if (!open || guideSeen !== true || client.phase !== 'idle' || briefResumeView) {
      return;
    }
    if (autoStartDoneRef.current || initialResumeDoneRef.current) {
      return;
    }
    autoStartDoneRef.current = true;
    void client.start().catch(() => {
      setGuideSeen(false);
    });
  }, [open, guideSeen, client.phase, briefResumeView, client]);

  // info brief-ready：本窗 end 发起的收敛 → 通知父级 Brief + 关全会话状态 + 关窗（X 静音路径仅清理客户端状态）；
  // info I3：非本窗发起（resume 命中 brief-ready 会话）→ 切内嵌 Brief 卡视图，等用户注入或继续讨论
  useEffect(() => {
    if (client.phase !== 'brief-ready' || !client.brief || briefNotifiedRef.current) {
      return;
    }
    briefNotifiedRef.current = true;
    if (!endFlowRef.current) {
      // info resume 命中 brief-ready：内嵌 Brief 卡视图（不回调父级不关窗）
      setBriefResumeView(true);
      return;
    }
    if (suppressBriefNotifyRef.current) {
      client.close();
      return;
    }
    onBriefReady?.(client.brief);
    client.close();
    onClose();
  }, [client, onBriefReady, onClose]);

  /** 内嵌 Brief 卡「继续讨论」：定向 resume 该会话（主进程置回 listening，历史保留）转回讨论窗 */
  const handleBriefResumeContinue = useCallback((): void => {
    const sessionId = client.snapshot?.sessionId ?? '';
    setBriefResumeView(false);
    void client.resume(sessionId || undefined).then((resumed) => {
      // info 恢复失败回退内嵌 Brief 卡，避免落到旧讨论窗展示历史消息
      if (!resumed) {
        setBriefResumeView(true);
      }
    });
  }, [client]);

  /** 内嵌 Brief 卡移除讨论：删除会话+检查点，成功后清父级卡片并关闭模态 */
  const handleRemoveBrief = useCallback(async (): Promise<boolean> => {
    const brief = client.brief;
    if (!brief) {
      return false;
    }
    const ok = await removeDiscussion(brief.sessionId);
    if (ok) {
      onDiscussionRemoved?.(brief.sessionId);
      setBriefResumeView(false);
      client.close();
      onClose();
    }
    return ok;
  }, [client, onClose, onDiscussionRemoved, removeDiscussion]);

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

  /** 结束讨论（底控按钮）：先弹二次确认，由用户选择是否生成卡片 */
  const handleEnd = useCallback((): void => {
    if (endFinishingRef.current) {
      return;
    }
    setEndConfirmOpen(true);
  }, []);

  /** 确认「生成卡片并结束」：标记本窗发起收敛（brief 产出走自动通知父级路径） */
  const handleConfirmGenerateEnd = useCallback((): void => {
    if (endFinishingRef.current || generateEndingRef.current) {
      return;
    }
    generateEndingRef.current = true;
    setEndConfirmOpen(false);
    suppressBriefNotifyRef.current = false;
    endFlowRef.current = true;
    void client
      .end()
      .catch(() => undefined)
      .finally(() => {
        generateEndingRef.current = false;
      });
  }, [client]);

  /** 确认「结束但不生成卡片」：清理主进程会话、关闭窗口且不产出 Brief */
  const handleConfirmNoCardEnd = useCallback(async (): Promise<void> => {
    if (endFinishingRef.current) {
      return;
    }
    endFinishingRef.current = true;
    setEndFinishing(true);
    suppressBriefNotifyRef.current = true;
    endFlowRef.current = true;
    try {
      await client.finish();
    } catch {
      // info 主进程错误已由客户端提示；仍继续本地收尾避免弹窗卡住
    }
    client.close();
    onClose();
    endFinishingRef.current = false;
    setEndFinishing(false);
    setEndConfirmOpen(false);
  }, [client, onClose]);

  /** 取消结束确认，继续讨论 */
  const handleCancelEnd = useCallback((): void => {
    if (endFinishingRef.current) {
      return;
    }
    setEndConfirmOpen(false);
  }, []);

  /** 发言即打断开关切换：请求期间锁定并禁用按钮，失败后恢复原状态由快照回包决定 */
  const handleToggleInterrupt = useCallback((): void => {
    if (interruptPendingRef.current) {
      return;
    }
    interruptPendingRef.current = true;
    setInterruptPending(true);
    void Promise.resolve(client.setInterrupt(!client.interruptOn))
      .catch(() => undefined)
      .finally(() => {
        interruptPendingRef.current = false;
        setInterruptPending(false);
      });
  }, [client]);

  /** 字幕开关切换 */
  const handleToggleSubtitle = useCallback((): void => {
    setSubtitleOn((v) => !v);
  }, []);

  /** 主持人模式切换：讨论中随时切换（brief 收敛视图不提供） */
  const handleToggleModerator = useCallback((): void => {
    void client.setModerator(!client.moderatorOn);
  }, [client]);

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
    <>
      <EditorThemeModal open={open} footer={null} closable={false} centered width={760}>
      {guideSeen === null ? (
        <div className="ref-vc-loading" />
      ) : !guideSeen ? (
        <GuideScreen onClose={onClose} onStart={handleStart} starting={starting} />
      ) : briefResumeView && client.brief ? (
        <div className="ref-vc-modal ref-vc-modal--brief">
          <VoiceTopBar
            elapsedSec={client.elapsedSec}
            subtitleOn={subtitleOn}
            onToggleSubtitle={handleToggleSubtitle}
            moderatorOn={client.moderatorOn}
            onToggleModerator={handleToggleModerator}
            interruptOn={client.interruptOn}
            interruptPending={interruptPending}
            onToggleInterrupt={handleToggleInterrupt}
            onToggleDepthMenu={handleToggleDepthMenu}
            onMinimize={client.minimize}
            onClose={onClose}
          />
          <div className="ref-vc-brief-slot">
            <BriefCard
              key={client.brief.sessionId}
              brief={client.brief}
              onSendText={onSendText}
              onContinue={handleBriefResumeContinue}
              onRemove={handleRemoveBrief}
            />
          </div>
        </div>
      ) : (
        <div className="ref-vc-modal">
          <VoiceTopBar
            elapsedSec={client.elapsedSec}
            subtitleOn={subtitleOn}
            onToggleSubtitle={handleToggleSubtitle}
            moderatorOn={client.moderatorOn}
            onToggleModerator={handleToggleModerator}
            interruptOn={client.interruptOn}
            interruptPending={interruptPending}
            onToggleInterrupt={handleToggleInterrupt}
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
            key={`rail-${client.snapshot?.sessionId ?? 'idle'}`}
            rail={client.rail}
            depth={depth}
            modelLabel={client.snapshot?.modelLabel ?? ''}
            pending={client.pending}
            onConfirmPending={client.confirmPending}
          />
          {client.moderatorOn && client.moderatorRoster ? (
            <ModeratorRosterBar participants={client.moderatorRoster} />
          ) : null}
          {subtitleOn ? (
            <SubtitleFlow
              key={`subtitle-${client.snapshot?.sessionId ?? 'idle'}`}
              messages={client.messages}
              streamingText={client.streamingText}
              phase={client.phase}
              speaking={client.speaking}
              agentWorking={client.agentWorking}
              agentWorkingSpeaker={client.agentWorkingSpeaker}
              progressSentenceId={client.progressSentenceId}
              pending={client.pending}
              scrollPendingTick={scrollPendingTick}
              onConfirmPending={client.confirmPending}
              onRetrySegment={client.retrySegment}
            />
          ) : (
            <VoiceStage
              phase={client.phase}
              speaking={client.speaking}
              volumeRef={client.volumeRef}
              agentWorking={client.agentWorking}
            />
          )}
          <VoiceControls
            muted={client.muted}
            converging={client.phase === 'converging'}
            uploading={uploading}
            onToggleMuted={() => void client.setMuted(!client.muted)}
            onEnd={handleEnd}
            onAttachFile={handleFile}
          />
          {depthMenuOpen && (
            <DepthMenu depth={depth} onSelect={handleDepthSelect} onDismiss={() => setDepthMenuOpen(false)} />
          )}
        </div>
      )}
      </EditorThemeModal>
      <Modal
        open={endConfirmOpen}
        title={t('vc.endConfirmTitle')}
        centered
        closable={false}
        mask={{ closable: false }}
        destroyOnHidden
        keyboard={!endFinishing}
        getContainer={resolveConfirmContainer}
        footer={
          <div className="ref-vc-end-confirm-actions">
            <Button disabled={endFinishing} onClick={handleCancelEnd}>
              {t('vc.endConfirmCancel')}
            </Button>
            <Button loading={endFinishing} disabled={endFinishing} onClick={() => void handleConfirmNoCardEnd()}>
              {t('vc.endConfirmNoCard')}
            </Button>
            <Button type="primary" disabled={endFinishing} onClick={handleConfirmGenerateEnd}>
              {t('vc.endConfirmGenerate')}
            </Button>
          </div>
        }
      >
        <div className="ref-vc-end-confirm-content">{t('vc.endConfirmContent')}</div>
      </Modal>
    </>
  );
}
