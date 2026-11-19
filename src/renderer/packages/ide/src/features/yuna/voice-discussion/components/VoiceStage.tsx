/**
 * 语音讨论空态舞台：粒子球 + 状态文案（请说，我在听.../正在听/可以继续说话来打断）。
 */

import type { DiscussionPhase } from '../../../../../../../../shared/ide/discussionSettings';
import { useI18n } from '../../i18n';
import { ParticleSphere } from './ParticleSphere';

/** 舞台入参 */
interface VoiceStageProps {
  /** 当前会话阶段 */
  phase: DiscussionPhase | 'idle';
  /** TTS 播放中（律动加强） */
  speaking: boolean;
}

/** 空态舞台组件 */
export function VoiceStage({ phase, speaking }: VoiceStageProps) {
  const { t } = useI18n();
  /** 状态文案：收音中 → 正在听；AI 播报 → 打断提示；默认 → 请说，我在听 */
  const statusText =
    phase === 'finalizing' ? t('vc.hearing') : phase === 'agent-speaking' ? t('vc.canInterrupt') : t('vc.listening');
  return (
    <div className="ref-vc-stage">
      <ParticleSphere active={speaking} />
      <div className="ref-vc-stage-status">{statusText}</div>
    </div>
  );
}
