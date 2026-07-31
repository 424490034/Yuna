/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable no-console */
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import {
  useRecorderFullClose,
  useRecorderFullGetDesktopSource,
} from './apis/recorderFull';
import {
  useAIKKRecordingSessionAcquire,
  useAIKKRecordingSessionRelease,
  useAIKKRecordingSessionRenew,
} from '../../apis/ai/aiKK';
import { IpcMainKey } from '../../consts/ipcRenderer';

const RECORDER_FULL_OWNER = 'recorder-full';
const RECORDING_SESSION_TTL_MS = 45_000;
const RECORDING_SESSION_RENEW_INTERVAL_MS = 30_000;

// 操作栏采用 demo“键帽”风格容器
const FloatingControlBar = styled.div`
  z-index: 9999;

  background: #e0e0e0;
  border-radius: 10px;
  padding: 20px;

  box-shadow: 0 10px 20px rgba(0, 0, 0, 0.1);

  display: flex;
  align-items: center;
  gap: 15px;
  flex-wrap: wrap;
  justify-content: center;

  -webkit-app-region: no-drag;
`;

// 按钮采用 demo“键帽”风格的交互与阴影
const NeumorphicButton = styled.button<{
  variant?: 'primary' | 'danger' | 'secondary';
}>`
  position: relative;
  background: #f5f5f5;
  border: none;
  border-radius: 8px;
  width: 60px;
  height: 60px;

  box-shadow:
    0 4px 0 #bdbdbd,
    0 6px 10px rgba(0, 0, 0, 0.1);

  color: ${(props) => {
    switch (props.variant) {
      case 'primary':
        return '#4CAF50';
      case 'danger':
        return '#f44336';
      default:
        return '#555';
    }
  }};
  font-size: 18px;
  cursor: pointer;
  transition: all 0.2s ease;
  transform-style: preserve-3d;
  transform: translateZ(0);

  display: flex;
  align-items: center;
  justify-content: center;

  &:hover {
    transform: translateY(-2px) translateZ(10px);
    box-shadow:
      0 6px 0 #bdbdbd,
      0 8px 15px rgba(0, 0, 0, 0.15);
  }

  &:active {
    transform: translateY(4px) translateZ(0);
    box-shadow:
      0 1px 0 #bdbdbd,
      0 3px 5px rgba(0, 0, 0, 0.1);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
    transform: none;
    box-shadow:
      0 4px 0 #bdbdbd,
      0 6px 10px rgba(0, 0, 0, 0.1);
  }
  -webkit-app-region: no-drag;
`;

// 计时器采用“键帽”风格的平面按键视觉
const TimerDisplay = styled.div`
  background: #f5f5f5;
  color: #333;
  padding: 10px 16px;
  border-radius: 8px;
  font-family: 'Courier New', monospace;
  font-weight: 600;
  font-size: 16px;

  box-shadow:
    0 4px 0 #bdbdbd,
    0 6px 10px rgba(0, 0, 0, 0.1);

  -webkit-app-region: no-drag;
`;

// 状态指示器
const StatusIndicator = styled.div<{ isRecording: boolean; isPaused: boolean }>`
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: ${(props) => {
    if (props.isRecording && !props.isPaused) return '#ff4444';
    if (props.isPaused) return '#ffaa00';
    return '#44ff44';
  }};

  box-shadow:
    0 0 10px
      ${(props) => {
        if (props.isRecording && !props.isPaused) return '#ff4444';
        if (props.isPaused) return '#ffaa00';
        return '#44ff44';
      }},
    inset 1px 1px 2px rgba(255, 255, 255, 0.3),
    inset -1px -1px 2px rgba(0, 0, 0, 0.3);

  animation: ${(props) =>
    props.isRecording && !props.isPaused ? 'pulse 1s infinite' : 'none'};

  @keyframes pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.5;
    }
  }
`;

// 麦克风按钮：按 demo 风格，使用文字颜色表现状态
const MicButton = styled(NeumorphicButton)<{
  enabled: boolean;
  active: boolean;
}>`
  background: #f5f5f5;
  color: ${(props) => {
    if (!props.enabled) return '#999';
    return props.active ? '#4CAF50' : '#00796b';
  }};
`;

// 麦克风频谱可视化（由下到上柱形效果）
const MicVisualizer = styled.div<{ enabled: boolean }>`
  position: absolute;
  bottom: 6px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: flex-end;
  gap: 2px;
  width: 28px;
  height: 18px;
  opacity: ${(p) => (p.enabled ? 1 : 0.4)};
  pointer-events: none;

  & > span {
    width: 2px;
    border-radius: 2px;
    background: linear-gradient(180deg, #a5d6a7 0%, #4caf50 100%);
    box-shadow: 0 0 6px rgba(76, 175, 80, 0.6);
  }
`;

export const RecorderFullPage = () => {
  const mediaStream = useRef<MediaStream | null>(null);
  const micStream = useRef<MediaStream | null>(null);
  const mediaRecorder = useRef<MediaRecorder | null>(null);
  const recordedChunks = useRef<Blob[]>([]);
  const audioTrack = useRef<MediaStreamTrack | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micLevelRafRef = useRef<number | null>(null);
  const recordingRenewTimerRef = useRef<number | null>(null);
  const recordingSessionAcquiredRef = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  // 还原时需要恢复max-width标志
  const needsRestoreMaxWidthRef = useRef(false);

  const [isPause, setIsPause] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isMute, setIsMute] = useState(false);
  const [isSave, setIsSave] = useState(false);
  const [isTerminating, setIsTerminating] = useState(false); // 是否正在终止录制
  const [isMicEnabled, setIsMicEnabled] = useState(true); // 默认开启麦克风
  const [isMicVoiceActive, setIsMicVoiceActive] = useState(false); // 录制中麦克风声量反馈
  const [micBars, setMicBars] = useState<number[]>(Array(12).fill(0));

  // 极小化状态管理
  const [isMinimized, setIsMinimized] = useState(false);

  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    let timer: number | undefined;
    if (isRecording && !isPause) {
      timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    }
    return () => {
      if (timer) window.clearInterval(timer);
    };
  }, [isRecording, isPause]);

  // isMinimized变化时，同步窗口大小
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (isMinimized) {
      // 极小化时恢复max-width约束
      el.style.maxWidth = '100vw';
      needsRestoreMaxWidthRef.current = false;
    } else {
      // 还原时临时移除max-width约束，让内容以自然尺寸渲染
      el.style.maxWidth = 'none';
      needsRestoreMaxWidthRef.current = true;
    }
  }, [isMinimized]);

  // API hooks
  const [, closeWin] = useRecorderFullClose();
  const [, getDesktopSource] = useRecorderFullGetDesktopSource();
  const [, acquireRecordingSession] = useAIKKRecordingSessionAcquire();
  const [, releaseRecordingSession] = useAIKKRecordingSessionRelease();
  const [, renewRecordingSession] = useAIKKRecordingSessionRenew();

  function formatTime(total: number) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  // 统一初始化录制器
  function setupRecorder(stream: MediaStream) {
    mediaStream.current = stream;
    audioTrack.current = stream.getAudioTracks()?.[0] ?? null;
    if (audioTrack.current) audioTrack.current.enabled = !isMute;

    const recorder = new MediaRecorder(stream);
    mediaRecorder.current = recorder;

    recorder.addEventListener('dataavailable', (e) => {
      if (e.data && e.data.size > 0) {
        recordedChunks.current.push(e.data);
      }
    });
    recorder.addEventListener('stop', () => {
      exportRecording();
    });

    recorder.start();
    setIsRecording(true);
    setIsPause(false);
    setSeconds(0);
  }

  function startMicLevelMonitor() {
    if (!micAnalyserRef.current) return;
    micAnalyserRef.current.fftSize = 512;
    const bufferLength = micAnalyserRef.current.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const tick = () => {
      if (!micAnalyserRef.current) return;
      micAnalyserRef.current.getByteFrequencyData(dataArray);
      const barCount = 12;
      const sliceSize = Math.floor(bufferLength / (barCount * 3));
      const bars: number[] = [];
      for (let i = 0; i < barCount; i += 1) {
        const start = i * sliceSize;
        let sum = 0;
        for (let j = 0; j < sliceSize; j += 1) {
          sum += dataArray[start + j] || 0;
        }
        const avg = sum / sliceSize; // 0..255
        bars.push(Math.min(1, avg / 180));
      }
      setMicBars(bars);
      const voiceAvg = bars.reduce((a, b) => a + b, 0) / bars.length;
      setIsMicVoiceActive(voiceAvg > 0.08);
      micLevelRafRef.current = window.requestAnimationFrame(tick);
    };
    tick();
  }

  function stopMicLevelMonitor() {
    if (micLevelRafRef.current) {
      window.cancelAnimationFrame(micLevelRafRef.current);
      micLevelRafRef.current = null;
    }
    setIsMicVoiceActive(false);
  }

  const stopRecordingSessionRenew = useCallback(() => {
    if (recordingRenewTimerRef.current !== null) {
      window.clearInterval(recordingRenewTimerRef.current);
      recordingRenewTimerRef.current = null;
    }
  }, []);

  const startRecordingSessionRenew = useCallback(() => {
    stopRecordingSessionRenew();
    recordingRenewTimerRef.current = window.setInterval(() => {
      void renewRecordingSession({
        data: {
          owner: RECORDER_FULL_OWNER,
          ttlMs: RECORDING_SESSION_TTL_MS,
        },
      });
    }, RECORDING_SESSION_RENEW_INTERVAL_MS);
  }, [renewRecordingSession, stopRecordingSessionRenew]);

  const releaseRecorderFullSession = useCallback(
    async (reason: 'manual' | 'permission-denied' | 'unmount') => {
      stopRecordingSessionRenew();
      if (!recordingSessionAcquiredRef.current) {
        return;
      }
      recordingSessionAcquiredRef.current = false;
      await releaseRecordingSession({
        data: {
          owner: RECORDER_FULL_OWNER,
          reason,
        },
      });
    },
    [releaseRecordingSession, stopRecordingSessionRenew],
  );

  async function startRecordingElectron() {
    const session = await acquireRecordingSession({
      data: {
        owner: RECORDER_FULL_OWNER,
        sourceKind: 'mixed',
        ttlMs: RECORDING_SESSION_TTL_MS,
      },
    });
    if (!session?.data?.success) {
      return;
    }
    recordingSessionAcquiredRef.current = true;

    try {
      const resp = await getDesktopSource();
      const source = resp?.data ?? null;

    if (!source || !source.id) {
      const fallback = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
      setupRecorder(fallback);
      startRecordingSessionRenew();
      return;
    }

    const constraints = {
      audio: {
        mandatory: {
          chromeMediaSource: 'desktop',
        },
      },
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: source.id,
        },
      },
    } as any;

    const stream: MediaStream =
      await navigator.mediaDevices.getUserMedia(constraints);

    const audioCtx = new (
      window.AudioContext || (window as any).webkitAudioContext
    )();
    audioContextRef.current = audioCtx;
    const destination = audioCtx.createMediaStreamDestination();

    const sysAudio = audioCtx.createMediaStreamSource(stream);
    sysAudio.connect(destination);

    if (isMicEnabled) {
      micStream.current = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      const micAudio = audioCtx.createMediaStreamSource(micStream.current);
      // 分支至分析器与合流目的地
      micAnalyserRef.current = audioCtx.createAnalyser();
      micAudio.connect(micAnalyserRef.current);
      micAudio.connect(destination);
      startMicLevelMonitor();
    }

    const mixedStream = new MediaStream([
      ...stream.getVideoTracks(),
      ...destination.stream.getAudioTracks(),
    ]);

      setupRecorder(mixedStream);
      startRecordingSessionRenew();
    } catch (err) {
      await releaseRecorderFullSession('permission-denied');
      throw err;
    }
  }

  // 静音/取消静音
  function muteRecording() {
    setIsMute(true);
    if (audioTrack.current) {
      audioTrack.current.enabled = false;
    }
  }
  function unmuteRecording() {
    setIsMute(false);
    if (audioTrack.current) {
      audioTrack.current.enabled = true;
    }
  }

  // 暂停/恢复录制
  function pauseRecording() {
    if (
      !isPause &&
      mediaRecorder.current &&
      mediaRecorder.current.state === 'recording'
    ) {
      mediaRecorder.current.pause();
      setIsPause(true);
    }
  }
  function resumeRecording() {
    if (
      isPause &&
      mediaRecorder.current &&
      mediaRecorder.current.state === 'paused'
    ) {
      mediaRecorder.current.resume();
      setIsPause(false);
    }
  }

  // 停止录制
  function stopRecording() {
    if (isRecording) {
      mediaRecorder.current?.stop();
      mediaStream.current?.getTracks().forEach((t) => t.stop());
      micStream.current?.getTracks().forEach((t) => t.stop());
      stopMicLevelMonitor();
      void releaseRecorderFullSession('manual');
      audioContextRef.current?.close();
      audioContextRef.current = null;
      micAnalyserRef.current = null;
      setIsRecording(false);
      setIsPause(false);
      console.log('录像完成！');
    }
  }

  // 保存录制
  function saveRecording() {
    setIsSave(true);
    stopRecording();
  }

  // 终止录制并关闭窗口
  function terminateRecordingAndClose() {
    setIsTerminating(true);
    setIsSave(true);
    stopRecording();
  }

  // 导出录制的数据
  function exportRecording() {
    if (recordedChunks.current.length > 0) {
      const blob = new Blob(recordedChunks.current, { type: 'video/webm' });
      recordedChunks.current = [];
      saveFile(blob);
    }
    setIsSave(false);
    if (isTerminating) {
      setTimeout(() => {
        closeWin();
      }, 1000); // 给保存操作一点时间
    }
    setIsTerminating(false);
  }

  // Blob 转 dataURL（base64）
  function blobToDataURL(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function saveFile(blob: Blob) {
    const fileName = `yuan-platform_${Date.now()}.webm`;
    try {
      const dataUrl = await blobToDataURL(blob);
      window.electron?.ipcRenderer.sendMessage(
        IpcMainKey.RecorderFullScreenDownloadVideo,
        [{ fileName, fileData: dataUrl }],
      );
      console.log('视频下载请求已发送');
    } catch (err) {
      console.error('保存失败', err);
    }
  }

  function handleToggleMute() {
    if (isMute) {
      unmuteRecording();
      return;
    }

    muteRecording();
  }

  function handleTogglePause() {
    if (isPause) {
      resumeRecording();
      return;
    }
    pauseRecording();
  }

  function handleCloseWin() {
    void releaseRecorderFullSession('manual');
    closeWin();
  }

  // 极小化和还原功能
  function handleMinimize() {
    setIsMinimized(true);
  }

  function handleRestore() {
    setIsMinimized(false);
  }

  // 8向窗口拖拽调整大小状态
  const dragStateRef = useRef<{
    startPos: [number, number];
    startSize: [number, number];
    startWinPos: [number, number];
    vec: [number, number];
  } | null>(null);

  // 鼠标移动时实时调用resizeTo/moveTo
  const handleResizeMouseMove = useCallback((e: MouseEvent) => {
    const state = dragStateRef.current;
    if (!state) return;

    const { startPos, startSize, startWinPos, vec } = state;
    const dy = e.clientY - startPos[0];
    const dx = e.clientX - startPos[1];

    let newH = startSize[0] + vec[0] * dy;
    let newW = startSize[1] + vec[1] * dx;
    // 最小尺寸约束
    newH = Math.max(newH, 100);
    newW = Math.max(newW, 200);

    const newX = startWinPos[1] + Math.min(vec[1], 0) * (newW - startSize[1]);
    const newY = startWinPos[0] + Math.min(vec[0], 0) * (newH - startSize[0]);

    try {
      window.resizeTo(newW, newH);
      window.moveTo(newX, newY);
    } catch {
      // 窗口可能已销毁
    }
  }, []);

  // 鼠标释放清理事件
  const handleResizeMouseUp = useCallback(() => {
    dragStateRef.current = null;
    document.removeEventListener('mousemove', handleResizeMouseMove);
    document.removeEventListener('mouseup', handleResizeMouseUp);
  }, [handleResizeMouseMove]);

  // 窗口拖拽调整大小：mousedown记录初始状态
  const handleResizeMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>, vec: [number, number]) => {
      e.preventDefault();
      e.stopPropagation();
      dragStateRef.current = {
        startPos: [e.clientY, e.clientX],
        startSize: [window.outerHeight, window.outerWidth],
        startWinPos: [window.screenTop, window.screenLeft],
        vec,
      };
      document.addEventListener('mousemove', handleResizeMouseMove);
      document.addEventListener('mouseup', handleResizeMouseUp);
    },
    [handleResizeMouseMove, handleResizeMouseUp],
  );

  useEffect(() => {
    return () => {
      void releaseRecorderFullSession('unmount');
    };
  }, [releaseRecorderFullSession]);

  // 监听容器尺寸变化，同步窗口大小
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let resizeRafId: number | null = null;

    const observer = new ResizeObserver(() => {
      const el = containerRef.current;
      if (!el) return;
      const { offsetWidth, offsetHeight } = el;
      if (offsetWidth <= 0 || offsetHeight <= 0) return;

      if (resizeRafId !== null) return;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = null;
        try {
          window.resizeTo(offsetWidth, offsetHeight);
          // 还原完成后恢复max-width约束
          if (needsRestoreMaxWidthRef.current) {
            needsRestoreMaxWidthRef.current = false;
            el.style.maxWidth = '';
          }
        } catch {
          // 窗口可能已销毁或平台不支持，静默处理
        }
      });
    });

    observer.observe(container);

    return () => {
      if (resizeRafId !== null) {
        window.cancelAnimationFrame(resizeRafId);
        resizeRafId = null;
      }
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      style={{ width: 'fit-content', maxWidth: '100vw', position: 'relative' }}
    >
      {/* 8向拖拽调整大小手柄 */}
      <ResizeContainer>
        {/* 上 */}
        <ResizeHandle
          cursor="n-resize"
          style={{
            top: 0,
            left: CORNER_SIZE,
            right: CORNER_SIZE,
            height: EDGE_THICKNESS,
          }}
          onMouseDown={(e) => handleResizeMouseDown(e, [-1, 0])}
        />
        {/* 下 */}
        <ResizeHandle
          cursor="s-resize"
          style={{
            bottom: 0,
            left: CORNER_SIZE,
            right: CORNER_SIZE,
            height: EDGE_THICKNESS,
          }}
          onMouseDown={(e) => handleResizeMouseDown(e, [1, 0])}
        />
        {/* 左 */}
        <ResizeHandle
          cursor="w-resize"
          style={{
            left: 0,
            top: CORNER_SIZE,
            bottom: CORNER_SIZE,
            width: EDGE_THICKNESS,
          }}
          onMouseDown={(e) => handleResizeMouseDown(e, [0, -1])}
        />
        {/* 右 */}
        <ResizeHandle
          cursor="e-resize"
          style={{
            right: 0,
            top: CORNER_SIZE,
            bottom: CORNER_SIZE,
            width: EDGE_THICKNESS,
          }}
          onMouseDown={(e) => handleResizeMouseDown(e, [0, 1])}
        />
        {/* 左上 */}
        <ResizeHandle
          cursor="nw-resize"
          style={{ top: 0, left: 0, width: CORNER_SIZE, height: CORNER_SIZE }}
          onMouseDown={(e) => handleResizeMouseDown(e, [-1, -1])}
        />
        {/* 右上 */}
        <ResizeHandle
          cursor="ne-resize"
          style={{ top: 0, right: 0, width: CORNER_SIZE, height: CORNER_SIZE }}
          onMouseDown={(e) => handleResizeMouseDown(e, [-1, 1])}
        />
        {/* 左下 */}
        <ResizeHandle
          cursor="sw-resize"
          style={{
            bottom: 0,
            left: 0,
            width: CORNER_SIZE,
            height: CORNER_SIZE,
          }}
          onMouseDown={(e) => handleResizeMouseDown(e, [1, -1])}
        />
        {/* 右下 */}
        <ResizeHandle
          cursor="se-resize"
          style={{
            bottom: 0,
            right: 0,
            width: CORNER_SIZE,
            height: CORNER_SIZE,
          }}
          onMouseDown={(e) => handleResizeMouseDown(e, [1, 1])}
        />
      </ResizeContainer>

      {!isMinimized && (
        <FloatingControlBar
          style={{
            pointerEvents: 'auto',
          }}
        >
          {/* 拖拽图标（仅此可拖动窗口） */}
          <DragIcon title="拖动窗口">⠿</DragIcon>
          {/* 状态指示器 */}
          <StatusIndicator isRecording={isRecording} isPaused={isPause} />

          <MicButton
            enabled={isMicEnabled}
            active={isRecording && isMicVoiceActive}
            onClick={() => setIsMicEnabled((v) => !v)}
            disabled={isRecording}
            title={isMicEnabled ? '麦克风已开启' : '麦克风已关闭'}
            style={{ position: 'relative' }}
          >
            {isMicEnabled ? '🎤' : '🔇'}
            {isRecording && isMicEnabled && (
              <MicVisualizer enabled={isMicEnabled}>
                {micBars.map((h, idx) => (
                  <span
                    key={idx}
                    style={{ height: `${Math.max(2, Math.round(h * 16))}px` }}
                  />
                ))}
              </MicVisualizer>
            )}
          </MicButton>

          {/* 关闭窗口/终止录制 */}
          {isRecording ? (
            <NeumorphicButton
              variant="danger"
              onClick={terminateRecordingAndClose}
              title={isTerminating ? '正在终止录制...' : '终止录制并保存视频'}
              disabled={isSave || isTerminating}
            >
              {isTerminating ? '⏳' : '⏹'}
            </NeumorphicButton>
          ) : (
            <NeumorphicButton
              variant="danger"
              onClick={handleCloseWin}
              title="关闭录制窗口"
            >
              ✕
            </NeumorphicButton>
          )}

          {/* 计时器显示 */}
          <TimerDisplay>{formatTime(seconds)}</TimerDisplay>

          {/* 控制按钮 */}
          {isSave ? (
            <NeumorphicButton disabled title="保存中...">
              ⏳
            </NeumorphicButton>
          ) : isRecording ? (
            <>
              <NeumorphicButton
                variant="secondary"
                onClick={handleTogglePause}
                title={isPause ? '恢复录制' : '暂停录制'}
              >
                {isPause ? '▶' : '⏸'}
              </NeumorphicButton>
              <NeumorphicButton
                variant="secondary"
                onClick={handleToggleMute}
                title={isMute ? '取消静音' : '静音'}
              >
                {isMute ? '🔇' : '🔊'}
              </NeumorphicButton>
              <NeumorphicButton
                variant="secondary"
                onClick={handleMinimize}
                title="极小化控制栏"
              >
                ➖
              </NeumorphicButton>
              <NeumorphicButton
                variant="primary"
                onClick={saveRecording}
                title="保存录制"
              >
                💾
              </NeumorphicButton>
            </>
          ) : (
            <>
              <NeumorphicButton
                variant="secondary"
                onClick={handleToggleMute}
                title={isMute ? '取消静音' : '静音'}
              >
                {isMute ? '🔇' : '🔊'}
              </NeumorphicButton>
              <NeumorphicButton
                variant="primary"
                onClick={startRecordingElectron}
                title="开始录制"
              >
                ⏺
              </NeumorphicButton>
            </>
          )}
        </FloatingControlBar>
      )}

      {isRecording && isMinimized && (
        <MiniControlBar
          style={{
            pointerEvents: 'auto',
          }}
        >
          <MiniDragIcon title="拖动窗口">⠿</MiniDragIcon>
          <MiniTimerDisplay>{formatTime(seconds)}</MiniTimerDisplay>
          <MiniButton
            variant="primary"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleRestore();
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
            }}
            title="还原控制栏"
          >
            ⬆
          </MiniButton>
        </MiniControlBar>
      )}
    </div>
  );
};

// 极小化控制栏采用 demo“键帽”风格容器
const MiniControlBar = styled.div`
  z-index: 9999;

  background: #e0e0e0;
  border-radius: 10px;
  padding: 8px;

  box-shadow: 0 8px 16px rgba(0, 0, 0, 0.1);

  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;

  -webkit-app-region: no-drag;
`;

// 迷你按钮采用“键帽”风格交互
const MiniButton = styled.button<{
  variant?: 'primary' | 'danger' | 'secondary';
}>`
  position: relative;
  background: #f5f5f5;
  border: none;
  border-radius: 8px;
  width: 32px;
  height: 32px;

  box-shadow:
    0 3px 0 #bdbdbd,
    0 4px 8px rgba(0, 0, 0, 0.2);

  color: ${(props) => {
    switch (props.variant) {
      case 'primary':
        return '#4CAF50';
      case 'danger':
        return '#f44336';
      default:
        return '#555';
    }
  }};
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s ease;
  transform-style: preserve-3d;
  transform: translateZ(0);

  display: flex;
  align-items: center;
  justify-content: center;

  &:hover {
    transform: translateY(-1px) translateZ(6px);
    box-shadow:
      0 4px 0 #bdbdbd,
      0 6px 10px rgba(0, 0, 0, 0.25);
  }

  &:active {
    transform: translateY(2px) translateZ(0);
    box-shadow:
      0 1px 0 #bdbdbd,
      0 2px 4px rgba(0, 0, 0, 0.3);
  }
  -webkit-app-region: no-drag;
`;

// 迷你计时器采用“键帽”风格
const MiniTimerDisplay = styled.div`
  background: #f5f5f5;
  color: #333;
  padding: 6px 10px;
  border-radius: 8px;
  font-family: 'Courier New', monospace;
  font-weight: 600;
  font-size: 12px;

  box-shadow:
    0 3px 0 #bdbdbd,
    0 4px 8px rgba(0, 0, 0, 0.2);

  -webkit-app-region: no-drag;
`;

// 拖拽图标（将该区域设为可拖拽窗口区域）
const DragIcon = styled.div`
  width: 30px;
  height: 60px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  color: #666;
  background: linear-gradient(145deg, #eaeaea, #d5d5d5);
  box-shadow:
    3px 3px 6px rgba(0, 0, 0, 0.15),
    -3px -3px 6px rgba(255, 255, 255, 0.9);
  cursor: move;
  -webkit-app-region: drag;
  user-select: none;
`;

const MiniDragIcon = styled(DragIcon)`
  width: 18px;
  height: 18px;
  font-size: 12px;
`;

// 拖拽调整大小容器（绝对定位覆盖8个方向）
const ResizeContainer = styled.div`
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 10000;
`;

// 拖拽调整大小手柄（8个方向）
const ResizeHandle = styled.div<{ cursor: string }>`
  position: absolute;
  pointer-events: auto;
  cursor: ${(p) => p.cursor};
  -webkit-app-region: no-drag;
`;

// 四角手柄尺寸
const CORNER_SIZE = 12;
// 四边手柄厚度
const EDGE_THICKNESS = 6;
