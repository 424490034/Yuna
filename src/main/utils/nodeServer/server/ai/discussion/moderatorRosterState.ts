/**
 * 主持人本轮角色状态维护：写回会话状态并广播 moderator-roster 事件。
 */
import type {
  ModeratorParticipant,
  ModeratorParticipantStatus,
} from '../../../../../../shared/ide/discussionSettings';
import type { DiscussionSessionState } from './discussionSessionHost';
import type { SessionActionContext } from './discussionSessionActions';

/** 发布本轮角色状态（主持人与被点名专家） */
export function publishRoster(
  ctx: SessionActionContext,
  state: DiscussionSessionState,
  participants: ModeratorParticipant[],
): void {
  state.moderatorRoster = participants.map((item) => ({
    speaker: { ...item.speaker },
    status: item.status,
  }));
  ctx.publish(
    {
      type: 'moderator-roster',
      participants: state.moderatorRoster.map((item) => ({
        speaker: { ...item.speaker },
        status: item.status,
      })),
    },
    state.sessionId,
  );
}

/** 按角色 id 更新状态并广播（找不到角色时保持原状） */
export function updateRosterStatus(
  ctx: SessionActionContext,
  state: DiscussionSessionState,
  speakerId: string,
  status: ModeratorParticipantStatus,
): void {
  publishRoster(
    ctx,
    state,
    state.moderatorRoster.map((item) =>
      item.speaker.id === speakerId ? { speaker: item.speaker, status } : item,
    ),
  );
}
