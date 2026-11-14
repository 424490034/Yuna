/**
 * 会话打包/解包接口
 *
 * 口径：
 * - 创建时附件缺省为引用模式，不执行脱敏；
 * - 条目先经安全投影再密封，避免异常字段进入包体；
 * - 读回时严格校验版本、编码、体积、路径与校验和。
 */

import {
  SESSION_PACK_MAGIC,
  SESSION_PACK_SCHEMA_VERSION,
  SESSION_PACK_VERSION,
} from './sessionPackConstants';
import { normalizeSessionPackPath } from './sessionPackPathCore';
import {
  openSessionPack,
  sealSessionPack,
} from './sessionPackSealCore';
import {
  normalizeSessionPackAttachment,
  sanitizeSessionPackEntries,
} from './sessionPackValidateCore';
import {
  SessionPackError,
  type CreateSessionPackInput,
  type SessionPackPayload,
  type SessionPackSealResult,
} from './sessionPackTypes';

/** 创建会话包（附件缺省引用，不执行脱敏） */
export function createSessionPack(input: CreateSessionPackInput): SessionPackSealResult {
  const session = input.session.cwd
    ? { ...input.session, cwd: normalizeSessionPackPath(input.session.cwd, 'cwd') }
    : input.session;
  const payload: SessionPackPayload = {
    schema: SESSION_PACK_MAGIC,
    schemaVersion: SESSION_PACK_SCHEMA_VERSION,
    session,
    entries: sanitizeSessionPackEntries(input.entries),
    attachments: (input.attachments ?? []).map(normalizeSessionPackAttachment),
  };
  return sealSessionPack(payload, { maxPayloadBytes: input.maxPayloadBytes });
}

export {
  openSessionPack,
  sealSessionPack,
  SESSION_PACK_MAGIC,
  SESSION_PACK_SCHEMA_VERSION,
  SESSION_PACK_VERSION,
  SessionPackError,
};
