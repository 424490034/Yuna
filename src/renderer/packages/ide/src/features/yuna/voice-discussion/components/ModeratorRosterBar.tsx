/**
 * 主持人本轮角色状态条：主持人 + 被点名专家，逐个展示分析中/思考中/发言中/已完成。
 * 舞台态与字幕态共用，避免用户面对空台干等。
 */

import type { ModeratorParticipant, ModeratorParticipantStatus } from '../../../../../../../../shared/ide/discussionSettings';
import { useI18n } from '../../i18n';

/** 状态文案 i18n key */
const STATUS_KEY: Record<ModeratorParticipantStatus, string> = {
  analyzing: 'vc.moderatorRoster.analyzing',
  thinking: 'vc.moderatorRoster.thinking',
  speaking: 'vc.moderatorRoster.speaking',
  done: 'vc.moderatorRoster.done',
  skipped: 'vc.moderatorRoster.skipped',
  failed: 'vc.moderatorRoster.failed',
};

/** 主持人角色状态条 Props */
interface ModeratorRosterBarProps {
  /** 本轮角色状态（主持人固定第一项） */
  participants: ModeratorParticipant[];
}

/** 主持人角色状态条 */
export function ModeratorRosterBar({ participants }: ModeratorRosterBarProps) {
  const { t } = useI18n();
  if (participants.length === 0) {
    return null;
  }
  return (
    <div
      className="ref-vc-moderator-roster"
      role="list"
      aria-label={t('vc.moderatorRoster.aria')}
    >
      {participants.map((participant) => {
        const stateLabel = t(STATUS_KEY[participant.status]);
        const isHost = participant.speaker.roleType === 'moderator';
        return (
          <div
            key={participant.speaker.id}
            className={`ref-vc-moderator-person ref-vc-moderator-person--${participant.status}${isHost ? ' is-host' : ''}`}
            role="listitem"
            aria-label={`${participant.speaker.name} ${stateLabel}`}
            title={`${participant.speaker.name} · ${stateLabel}`}
          >
            <span className="ref-vc-moderator-dot" aria-hidden="true" />
            <span className="ref-vc-moderator-name">{participant.speaker.name}</span>
            <span className="ref-vc-moderator-state">{stateLabel}</span>
          </div>
        );
      })}
    </div>
  );
}
