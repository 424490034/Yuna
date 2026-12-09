import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Button, Switch } from 'antd';
import {
  Microphone,
  Pause,
  Play,
  Power,
  Transform,
} from '@icon-park/react';
import { IconPack } from '../../../../../../../../components/Icon';
import { RecordingHistoryList } from './components/RecordingHistoryList';
import { useRecordingPopupState } from './hooks/useRecordingPopupState';
import { useMacOSSettings } from '../../../../hooks/useMacOSSettings';
import { useMenuBarPopupLayout } from '../../useMenuBarPopupLayout';

export const RecordingPopup: React.FC = () => {
  const { menuBarPosition } = useMacOSSettings();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popupLayout = useMenuBarPopupLayout(menuBarPosition, anchorRef);
  const { isOpen, toggle, close, popupRef, config, history, status } =
    useRecordingPopupState();
  const clickTimerRef = useRef<number | null>(null);

  /* 外部图标：空闲/录音中/转码中 */
  const outerIcon = useMemo(() => {
    if (status.isConverting) return Transform;
    return Microphone;
  }, [status.isConverting]);

  /* 外部图标颜色 */
  const outerIconColor = useMemo(() => {
    if (status.isConverting) return '#f59e0b';
    if (status.isRecording) return '#ef4444';
    return 'currentColor';
  }, [status.isConverting, status.isRecording]);

  /* 外部按钮颜色 */
  const iconColor = useMemo(
    () =>
      status.isRecording || status.isConverting
        ? 'var(--theme-text-primary)'
        : 'var(--theme-text-secondary)',
    [status.isRecording, status.isConverting],
  );

  /* 外部按钮旁文字 */
  const outerText = useMemo(() => {
    if (status.isConverting) return '转码中';
    if (status.isRecording) return status.elapsedText;
    return '';
  }, [status.isConverting, status.isRecording, status.elapsedText]);

  /* 录音控制按钮状态 */
  const controlIcon = useMemo(
    () => (status.isRecording && !status.isPaused ? Pause : Play),
    [status.isRecording, status.isPaused],
  );

  /* 录音控制按钮标题 */
  const controlTitle = useMemo(() => {
    if (!status.isRecording) return '开始录音';
    return status.isPaused ? '继续录音' : '暂停录音';
  }, [status.isRecording, status.isPaused]);

  /* 录音控制按钮点击事件 */
  const handleControlClick = useCallback(() => {
    if (!status.isRecording) {
      void status.onStartRecording();
      return;
    }
    status.onTogglePauseResume();
  }, [status]);

  /* 单击打开弹框 */
  const handleSingleClick = useCallback(() => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
    }

    clickTimerRef.current = window.setTimeout(() => {
      popupLayout.updateAnchorRect();
      toggle();
      clickTimerRef.current = null;
    }, 260);
  }, [popupLayout, toggle]);

  /* 双击开始录音 */
  const handleDoubleClick = useCallback(() => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }

    if (!status.isRecording) {
      void status.onStartRecording();
    }
  }, [status]);

  /* 清理定时器 */
  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
    };
  }, []);

  return (
    <div className="relative" ref={popupRef}>
      <button
        ref={anchorRef}
        type="button"
        onClick={handleSingleClick}
        onDoubleClick={handleDoubleClick}
        className="h-full flex items-center gap-1 px-2 rounded transition-colors hover:bg-white/10"
        style={{ color: iconColor }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = 'var(--theme-text-primary)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = iconColor;
        }}
      >
        <IconPack Comp={outerIcon} size={16} color={outerIconColor} />
        {outerText && (
          <span className="text-xs font-medium">{outerText}</span>
        )}
      </button>

      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={popupLayout.overlayClassName}
              onClick={close}
            />

            <motion.div
              initial={popupLayout.initial}
              animate={popupLayout.animate}
              exit={popupLayout.exit}
              transition={popupLayout.transition}
              className={`${popupLayout.popupClassName} w-80 backdrop-blur-2xl shadow-2xl border p-4`}
              style={{
                ...popupLayout.popupStyle,
                backgroundColor: 'var(--theme-glass-bg)', borderRadius: 'var(--wacos-cc-panel-radius)',
                borderColor: 'var(--theme-glass-border)',
                color: 'var(--theme-text-primary)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2">
                  <IconPack
                    Comp={status.isConverting ? Transform : Microphone}
                    size={16}
                    color={
                      status.isConverting
                        ? '#f59e0b'
                        : 'var(--theme-text-primary)'
                    }
                  />
                  <span
                    className="text-sm font-semibold"
                    style={{ color: 'var(--theme-text-primary)' }}
                  >
                    {status.isConverting ? '转码中...' : '录音'}
                  </span>
                  {status.isRecording && !status.isConverting && (
                    <span
                      className="text-xs"
                      style={{ color: 'var(--theme-text-secondary)' }}
                    >
                      {status.elapsedText}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="text"
                    shape="circle"
                    loading={status.loading || status.isConverting}
                    onClick={handleControlClick}
                    className="flex items-center justify-center border-none bg-white/10 hover:bg-white/20"
                    icon={
                      <IconPack
                        Comp={controlIcon}
                        size={16}
                        color="var(--theme-text-primary)"
                      />
                    }
                    title={controlTitle}
                    disabled={status.isConverting}
                  />
                  <Button
                    type="text"
                    shape="circle"
                    onClick={status.onStop}
                    className="flex items-center justify-center border-none bg-white/10 hover:bg-red-500/80"
                    icon={
                      <IconPack
                        Comp={Power}
                        size={16}
                        color="var(--theme-text-primary)"
                      />
                    }
                    title="停止录音"
                    disabled={!status.isRecording || status.isConverting}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-white/10 p-3 mb-4">
                <div className="flex items-center justify-between gap-3">
                  <span
                    className="text-sm"
                    style={{ color: 'var(--theme-text-primary)' }}
                  >
                    麦克风
                  </span>
                  <Switch
                    checked={config.microphone.checked}
                    loading={config.microphone.loading}
                    onChange={config.microphone.onChange}
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span
                    className="text-sm"
                    style={{ color: 'var(--theme-text-primary)' }}
                  >
                    系统音频
                  </span>
                  <Switch
                    checked={config.systemAudio.checked}
                    loading={config.systemAudio.loading}
                    onChange={config.systemAudio.onChange}
                  />
                </div>
              </div>

              <div>
                <div
                  className="mb-2 text-sm font-medium"
                  style={{ color: 'var(--theme-text-primary)' }}
                >
                  历史录音
                </div>
                <RecordingHistoryList history={history} />
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
