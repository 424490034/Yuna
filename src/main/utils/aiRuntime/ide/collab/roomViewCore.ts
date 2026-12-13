/**
 * 房间与 guest 的公共视图构造，过滤口令、密钥与 relay 令牌。
 */
import type { CollabGuestRecord, CollabGuestView, CollabRoomRecord, CollabRoomView } from './roomTypes';

/** 生成房间公共视图 */
export function roomView(room: CollabRoomRecord): CollabRoomView {
  const relay = room.relay?.describe();
  const relayGuests = (room.relay?.peerViews() ?? []).filter(peer => peer.role === 'guest').length;
  return {
    roomId: room.roomId,
    hostId: room.hostId,
    sessionId: room.sessionId,
    scope: room.scope,
    readOnly: room.readOnly,
    participants: room.guests.size + relayGuests + 1,
    entryCount: room.entries.length,
    snapshotDigest: room.snapshotDigest,
    baseSeq: room.log.baseSeq,
    nextSeq: room.log.nextSeq,
    relayEnabled: relay?.enabled ?? false,
    relayStatus: relay?.status ?? 'disabled',
    inputRequired: room.sessionState?.inputRequired ?? false,
    inputKind: room.sessionState?.inputKind ?? null,
  };
}

/** 生成 guest 公共视图 */
export function guestView(guest: CollabGuestRecord): CollabGuestView {
  return {
    guestId: guest.guestId,
    displayName: guest.displayName,
    readOnly: guest.readOnly,
    entryCount: guest.entries.length,
    lastSeq: guest.lastSeq,
  };
}
