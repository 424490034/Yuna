/** 助手消息朗读按钮（悬停操作条，纯展示） */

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

/** 助手消息朗读按钮 */
export function AssistantSpeakButton({ state, failed, onToggle }: Props) {
  const { t } = useI18n();
  const isPlaying = state === 'playing';
  const isPending = state === 'pending';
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
        className={`ref-speak-btn${isPlaying ? ' is-playing' : ''}`}
        title={title}
        aria-label={title}
        aria-busy={isPending}
        disabled={isPending}
        onClick={onToggle}
      >
        <span className="ref-speak-icon" aria-hidden>
          <SpeakIcon playing={isPlaying} />
        </span>
        <span className="ref-speak-label">{label}</span>
      </button>
    </div>
  );
}
