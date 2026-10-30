/** 助手消息朗读按钮（纯图标，无可见文字） */

import { useI18n } from '../../i18n';
import type { SpeechPlaybackState } from '../../hooks/useSpeechPlayback';

interface Props {
  /** 当前消息的朗读状态 */
  state: SpeechPlaybackState;
  /** 最近一次朗读是否失败 */
  failed: boolean;
  /** 点击切换朗读/停止 */
  onToggle: () => void;
}

/** 喇叭图标（播放中切换为停止方块） */
function SpeakIcon({ playing }: { playing: boolean }) {
  if (playing) {
    return (
      <svg viewBox="0 0 16 16" role="presentation" focusable="false">
        <rect x="4" y="4" width="8" height="8" rx="1.5" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" role="presentation" focusable="false">
      <path
        d="M3 6.5h2.2L8 4.2v7.6L5.2 9.5H3a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1Z"
        fill="currentColor"
      />
      <path
        d="M10.4 5.6a3.2 3.2 0 0 1 0 4.8M12.2 4a5.4 5.4 0 0 1 0 8"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

/** 助手消息朗读按钮：仅展示图标，文字仅供无障碍读屏 */
export function AssistantSpeakButton({ state, failed, onToggle }: Props) {
  const { t } = useI18n();
  const isPlaying = state === 'playing';
  const isPending = state === 'pending';
  // info 文案只用于 title / aria-label，不在视觉上呈现
  const label = isPending
    ? t('agent.message.speaking')
    : isPlaying
      ? t('agent.message.stopSpeak')
      : t('agent.message.speak');
  const title = failed && state === 'idle' ? t('agent.message.speakFailed') : label;

  return (
    <div className={`ref-speak-bar${isPlaying || isPending ? ' is-active' : ''}`}>
      <button
        type="button"
        className={`ref-speak-btn ref-speak-btn--icon${isPlaying ? ' is-playing' : ''}`}
        title={title}
        aria-label={title}
        aria-busy={isPending}
        disabled={isPending}
        onClick={onToggle}
      >
        <span className="ref-speak-icon" aria-hidden="true">
          <SpeakIcon playing={isPlaying} />
        </span>
      </button>
    </div>
  );
}
