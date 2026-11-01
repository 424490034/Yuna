import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { PetStage } from './PetStage';
import { PetBubble } from './PetBubble';
import { PeekEdge, type PeekSide } from './PeekEdge';
import { usePetRoam, type PetPosition } from './hooks/usePetRoam';
import { usePetSettings } from './hooks/usePetSettings';
import { usePetAnimation } from './hooks/usePetAnimation';
import { usePetInteractions } from './hooks/usePetInteractions';
import {
  useIdeWorkEvents,
  type WorkEndResult,
} from './hooks/useIdeWorkEvents';
import { useTimeAwareness, type TimeScene } from './hooks/useTimeAwareness';
import { useLocalReminders, type LocalReminderSettings } from './hooks/useLocalReminders';
import { usePetEventHandlers } from './hooks/usePetEventHandlers';
import { useWorkOutputBubble } from './hooks/useWorkOutputBubble';
import { useFocusThread } from './hooks/useFocusThread';
import type { UsageReportPayload } from './hooks/useIdeWorkEvents';
import { UsageBoard } from './UsageBoard';
import { ANIMATION_GROUPS } from './consts/animations';
import { PET_PHRASES, pickPhrase } from './consts/phrases';
import { clamp } from './utils/schedule';
import { usePetSettingsUpdate } from '../../../../apis/ai/petDesktop';
import { usePetVoiceInput } from './hooks/usePetVoiceInput';

/** 宠物显示尺寸夹取区间（px，与设置存储/RPC 白名单一致），实际值取设置快照 */
const PET_SIZE_MIN = 40;
const PET_SIZE_MAX = 400;
/** 设置缺失时的兜底尺寸（px） */
const PET_SIZE_FALLBACK = 260;

/** 桌宠组件入参（全屏穿透架构：拖拽只改宠物坐标，窗口固定） */
export type WhalePetProps = {
  /** 穿透控制器（页面级单实例下传；true=穿透 false=可交互） */
  forwardController: (forward: boolean) => void;
};

/** 根容器（全屏透明窗口内的定位父级） */
const PetRoot = styled.div`
  position: absolute;
  inset: 0;
  overflow: hidden;
`;

/** 漫游容器（绝对定位到视口坐标，CSS 缓动移动；拖拽中或贴边时关闭缓动） */
const RoamBox = styled.div<{ $x: number; $y: number; $frozen: boolean }>`
  position: absolute;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  transition: ${({ $frozen }) =>
    $frozen ? 'none' : 'left 2.4s ease-in-out, top 2.4s ease-in-out'};
  will-change: left, top;
`;

/** 📊 看板切换按钮（宠物右上角小徽标） */
const BoardToggle = styled.button`
  position: absolute;
  top: -6px;
  right: -6px;
  border: none;
  border-radius: 999px;
  width: 26px;
  height: 26px;
  font-size: 13px;
  cursor: pointer;
  background: rgba(20, 22, 28, 0.85);
  z-index: 15;

  &:hover {
    background: rgba(40, 44, 54, 0.95);
  }
`;

/** 🎤 语音输入按钮（宠物左上角小徽标；STT 不可用时不渲染） */
const MicToggle = styled.button`
  position: absolute;
  top: -6px;
  left: -6px;
  border: none;
  border-radius: 999px;
  width: 26px;
  height: 26px;
  font-size: 13px;
  cursor: pointer;
  background: rgba(20, 22, 28, 0.85);
  z-index: 15;

  &:hover {
    background: rgba(40, 44, 54, 0.95);
  }
`;

/** 舞台包装（气泡锚点 + 命中检测容器） */
const StageBox = styled.div`
  position: relative;
`;

/** DeepSeek 娘桌宠（全屏点击穿透 + 视口漫游 + 贴边偷看） */
export const WhalePet: React.FC<WhalePetProps> = ({ forwardController }) => {
  /** 动画编排（待机轮播/单次插播/工作轮播） */
  const animation = usePetAnimation();
  const {
    stageRef,
    phaseRef,
    isWorkingRef,
    bubbleMessage,
    playIdleCycle,
    playSpecial,
    showMessage,
  } = animation;

  /** 设置快照订阅（'settings' 事件维护；含 ref 供回调读最新值） */
  const { settings, settingsRef } = usePetSettings();

  /** 语音输入（挂载自检 TTS/STT；麦克风录音 → ide 转写） */
  const voiceInput = usePetVoiceInput();
  /** 语音能力提醒已展示标记（每次会话仅提醒一次） */
  const voiceNoticeShownRef = useRef(false);
  /** 最近一次转写文本引用（气泡点击复制源） */
  const lastTranscriptRef = useRef('');
  /** TTS/STT 自检结果变化：不可用时气泡提醒一次 */
  useEffect(() => {
    const status = voiceInput.voiceStatus;
    if (!status || voiceNoticeShownRef.current) {
      return;
    }
    voiceNoticeShownRef.current = true;
    if (!status.tts.ok || !status.stt.ok) {
      /** 缺失项文案（TTS/STT 分开列） */
      const missing: string[] = [];
      if (!status.tts.ok) {
        missing.push('语音播报');
      }
      if (!status.stt.ok) {
        missing.push('语音输入');
      }
      showMessage(`${missing.join('、')}未就绪，可在 ide 设置 → 语音中配置`);
    }
  }, [voiceInput.voiceStatus, showMessage]);

  /** 宠物显示尺寸（从设置夹取 240-400；缺失时兜底 260） */
  const petSize = useMemo(
    () => clamp(settings?.size ?? PET_SIZE_FALLBACK, PET_SIZE_MIN, PET_SIZE_MAX),
    [settings],
  );

  /** 贴边偷看状态（本体隐藏、动画暂停；与漫游互斥） */
  const [peekSide, setPeekSide] = useState<PeekSide | null>(null);
  /** 贴边前位置记忆（唤出时回到贴边前附近） */
  const prePeekPositionRef = useRef<PetPosition | null>(null);

  /** 提醒调度设置切片引用（useLocalReminders 每 tick 读取） */
  const reminderSettingsRef = useRef<LocalReminderSettings | null>(null);

  /** 用量报表状态（📊 看板数据源；随收工推送刷新） */
  const [usageReport, setUsageReport] = useState<UsageReportPayload | null>(null);
  /** 看板弹层开关 */
  const [boardOpen, setBoardOpen] = useState(false);

  /** 工作输出打字机气泡（单实例：handlers 喂入，渲染层消费同一实例） */
  const workOutput = useWorkOutputBubble({
    enabled: settings?.workOutputBubble ?? true,
  });

  /** ide 事件与本地提醒处理器 */
  const {
    handleWorkStart,
    handleWorkEnd,
    handleWorkLong,
    handleWaitingInput,
    handleSubTaskSettled,
    handleWorkOutput,
    handleNotice,
    handlePomodoro,
    handleNightCare,
    handleTheater,
  } = usePetEventHandlers({ animation, settings: { settings, settingsRef }, reminderSettingsRef, workOutput });

  /** 位置记忆写入（拖拽松手持久化视口坐标，fire-and-forget） */
  const [, updatePetSettings] = usePetSettingsUpdate();

  /** 拖动落定回调（非贴边时持久化位置；贴边时记录位置并暂停动画） */
  const handleDragSettle = useCallback(
    (position: PetPosition, side: PeekSide | null) => {
      if (!side) {
        // info 非贴边落定：持久化视口坐标（与 usePetRoam 读路径语义一致）
        void updatePetSettings({ data: { posX: position.x, posY: position.y } }).catch(() => undefined);
        return;
      }
      prePeekPositionRef.current = position;
      setPeekSide(side);
      stageRef.current?.stop();
    },
    [stageRef, updatePetSettings],
  );

  /** 位置引擎（固定位置 + 用户拖动 + 贴边判定；无自动漫游） */
  const roam = usePetRoam({
    petSize,
    posX: settings?.posX ?? null,
    posY: settings?.posY ?? null,
    onDragStartMove: useCallback(() => {
      setPeekSide(null);
      prePeekPositionRef.current = null;
    }, []),
    onDragSettle: handleDragSettle,
  });

  /** 智能跳转控制器（clickToIde 开关与防重复点击在控制器内判定） */
  const { focusThread } = useFocusThread({ settingsRef });



  /** 气泡点击（无跳转目标时复制最近转写文本到剪贴板） */
  const handleBubbleCopy = useCallback(() => {
    const threadId = animation.bubbleActionRef.current;
    if (threadId) {
      focusThread(threadId);
      animation.showMessage('');
      return;
    }
    const text = lastTranscriptRef.current;
    if (text) {
      void navigator.clipboard?.writeText(text).catch(() => undefined);
    }
  }, [animation, focusThread]);

  /** 转写文本变化 → 气泡展示（可复制，8s 自动消退） */
  useEffect(() => {
    if (!voiceInput.transcript) {
      return;
    }
    lastTranscriptRef.current = voiceInput.transcript;
    showMessage(`${voiceInput.transcript}\n（已识别，点击气泡可复制）`);
    // info 转写文本展示后即清（气泡层复制走 PetBubble onClick 的 threadId 分支外的复制路径）
    voiceInput.clearTranscript();
  }, [voiceInput.transcript, showMessage, voiceInput]);

  /** 📊 看板开关切换 */
  const handleBoardToggle = useCallback(() => {
    setBoardOpen((prev) => !prev);
  }, []);

  /** 指针/睡眠/拖动交互（拖动回调重定向到漫游引擎，不再移动窗口） */
  const interaction = usePetInteractions({
    animation,
    onWindowDragStart: roam.dragStart,
    onWindowDragMove: roam.dragMove,
    onWindowDragEnd: roam.dragEnd,
  });

  /** 宠物区域进入：暂停穿透恢复交互（forward 模式仅转发 mousemove，enter/leave 不可靠） */
  const handlePetEnter = useCallback(() => {
    forwardController(false);
  }, [forwardController]);

  /** 宠物区域离开：恢复穿透 */
  const handlePetLeave = useCallback(() => {
    forwardController(true);
  }, [forwardController]);

  /**
   * 根容器 mousemove 穿透判定（穿透窗口唯一可靠的事件源）：
   * 命中宠物 hit 区（本体/气泡/按钮/贴边热区）退出穿透，其余恢复穿透
   */
  const handleRootMouseMove = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const hit = (event.target as HTMLElement | null)?.closest?.('[data-pet-hit]');
      forwardController(!hit);
    },
    [forwardController],
  );

  /** 贴边偷看唤醒（回到贴边前位置并恢复待机动画） */
  const handlePeekWake = useCallback(() => {
    const remembered = prePeekPositionRef.current;
    setPeekSide(null);
    if (remembered) {
      roam.fixTo(remembered.x, remembered.y);
    } else {
      roam.wake();
    }
    playIdleCycle();
  }, [roam, playIdleCycle]);

  /** 贴边期间持续冻结动画 */
  useEffect(() => {
    if (peekSide) {
      stageRef.current?.stop();
    }
  }, [peekSide, stageRef]);

  /** 时间感知（仅空闲阶段消费；贴边期间或总开关关闭时不触发） */
  useTimeAwareness({
    onTrigger: useCallback(
      (scene: TimeScene) => {
        if (phaseRef.current !== 'idle' || peekSide) {
          return;
        }
        // info 总开关关闭时静默（禁用全部自动行为）
        if (settings && !settings.enabled) {
          return;
        }
        if (scene === 'morning') {
          playSpecial(ANIMATION_GROUPS.timeMorning, pickPhrase(PET_PHRASES.morning));
        } else if (scene === 'lunch') {
          playSpecial(ANIMATION_GROUPS.timeLunch, pickPhrase(PET_PHRASES.lunch));
        } else {
          playSpecial(ANIMATION_GROUPS.timeNight, pickPhrase(PET_PHRASES.night));
        }
      },
      [phaseRef, peekSide, playSpecial, settings],
    ),
  });

  /** 订阅主进程 ide 工作事件（含打字机/提醒/设置分发） */
  useIdeWorkEvents({
    onWorkStart: (title: string) => {
      // info 总开关关闭时静默工作链路表达（动画轮播仍由本地状态驱动，不播气泡/语音）
      if (settingsRef.current && !settingsRef.current.enabled) {
        return;
      }
      workOutput.stop();
      handleWorkStart(title);
    },
    onWorkEnd: (result: WorkEndResult) => {
      if (settingsRef.current && !settingsRef.current.enabled) {
        return;
      }
      workOutput.stop();
      handleWorkEnd(result);
    },
    onWorkLong: handleWorkLong,
    onWaitingInput: handleWaitingInput,
    onSubTaskSettled: handleSubTaskSettled,
    onWorkOutput: handleWorkOutput,
    onNotice: handleNotice,
    onUsageReport: useCallback((report: UsageReportPayload) => {
      setUsageReport(report);
    }, []),
    onSettings: () => undefined,
  });

  /** 本地提醒调度（interval + 时间戳判定） */
  useLocalReminders({
    callbacks: {
      onPomodoro: handlePomodoro,
      onNightCare: handleNightCare,
      onTheater: handleTheater,
    },
    settingsRef: reminderSettingsRef,
    workingState: { isWorking: () => isWorkingRef.current },
  });

  /** 挂载启动待机轮播 */
  useEffect(() => {
    playIdleCycle();
  }, [playIdleCycle]);

  /** 贴边态渲染：本体隐藏仅展示贴边图（热区命中由根 mousemove 判定） */
  if (peekSide) {
    return (
      <PetRoot onMouseMove={handleRootMouseMove}>
        <PeekEdge
          side={peekSide}
          size={petSize}
          onWake={handlePeekWake}
          onEnter={handlePetEnter}
          onLeave={handlePetLeave}
        />
      </PetRoot>
    );
  }

  /** 打字机文本非空时替换常规气泡 */
  const bubbleText = workOutput.displayText || bubbleMessage;

  return (
    <PetRoot onMouseMove={handleRootMouseMove}>
      {/* 📊 用量看板弹层（costEnabled 开启且有数据时可在宠物上方触发） */}
      {boardOpen && usageReport && (
        <UsageBoard
          hours={usageReport.hours}
          days={usageReport.days}
          recent24h={usageReport.recent24h}
          today={usageReport.today}
          cacheHitRate={usageReport.cacheHitRate}
          onClose={() => setBoardOpen(false)}
        />
      )}
      <RoamBox $x={roam.position.x} $y={roam.position.y} $frozen={peekSide !== null}>
        <StageBox data-pet-hit onMouseEnter={handlePetEnter} onMouseLeave={handlePetLeave}>
          <PetBubble message={bubbleText} onClick={handleBubbleCopy} />
          {voiceInput.sttAvailable && (
            <MicToggle
              onClick={(e) => {
                e.stopPropagation();
                voiceInput.toggleRecording();
              }}
              title={voiceInput.recording ? '停止并识别' : '语音输入'}
            >
              {voiceInput.recording ? '⏹' : voiceInput.transcribing ? '…' : '🎤'}
            </MicToggle>
          )}
          {settings?.costEnabled && usageReport && usageReport.recent24h.turns > 0 && (
            <BoardToggle
              onClick={handleBoardToggle}
              title="用量看板"
            >
              📊
            </BoardToggle>
          )}
          <PetStage
            ref={stageRef}
            size={petSize}
            onPointerDown={interaction.onPointerDown}
            onPointerMove={interaction.onPointerMove}
            onPointerUp={interaction.onPointerUp}
            onPointerCancel={interaction.onPointerCancel}
            onClick={interaction.onClick}
            onDoubleClick={interaction.onDoubleClick}
          />
        </StageBox>
      </RoamBox>
    </PetRoot>
  );
};
