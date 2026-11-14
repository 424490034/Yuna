/**
 * 协作帧编解码入口（纯 core，无外部依赖）。
 * 所有进入业务层的帧都必须先经过 decodeFrame，避免非法字段污染房间状态。
 */
import { COLLAB_MAX_FRAME_BYTES, collabFail, collabOk, type CollabFrame, type CollabResult } from './types';
import { validateFrame } from './protocolFrameValidate';

export { validateFrame } from './protocolFrameValidate';

/** 文本编码器（帧大小按 UTF-8 字节计） */
const textEncoder = new TextEncoder();

/** 文本解码器 */
const textDecoder = new TextDecoder();

/** 编码帧并执行边界校验 */
export function encodeFrame(frame: CollabFrame): CollabResult<string> {
  const validation = validateFrame(frame);
  if (!validation.ok) {
    return validation;
  }
  const json = JSON.stringify(frame);
  if (textEncoder.encode(json).byteLength > COLLAB_MAX_FRAME_BYTES) {
    return collabFail('frame-too-large', '帧超过最大字节数');
  }
  return collabOk(json);
}

/** 解码帧并执行边界校验 */
export function decodeFrame(raw: string | Uint8Array): CollabResult<CollabFrame> {
  const text = typeof raw === 'string' ? raw : textDecoder.decode(raw);
  if (textEncoder.encode(text).byteLength > COLLAB_MAX_FRAME_BYTES) {
    return collabFail('frame-too-large', '帧超过最大字节数');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return collabFail('invalid-frame', '帧不是合法 JSON');
  }
  return validateFrame(parsed);
}
