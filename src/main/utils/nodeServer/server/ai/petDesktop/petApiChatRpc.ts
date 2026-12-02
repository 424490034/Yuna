/**
 * petApiChat — 对外 API 对话通道：POST 生成一轮 / GET 读记忆窗口 / DELETE 删轮次或清空。
 *
 * 生成走渲染层事件桥（LLM 与气泡在桌宠窗内）；记忆读写直接复用 petChatMemory 持久层，
 * 与桌宠自身对话共用同一份记忆（ts 成对语义一致）。
 */
import type { LogicFuncProps } from '../../../router';
import {
  clearPetMemory,
  clearResidualMemory,
  deletePetMemoryPairs,
  listPetMemory,
  listResidualMemory,
  type PetChatMemoryMessage,
} from '../../../../petDesktop/petChatMemory';
import { requestPetApiReply } from '../../../../petDesktop/petApiEventBridge';
import {
  savePetAttachment,
  type PetAttachmentSaveInput,
} from '../../../../petDesktop/petAttachments';

/** 单轮对话等待上限（LLM 轮次可能较慢） */
const CHAT_TIMEOUT_MS = 30_000;

/** 对话通道请求体 */
interface PetApiChatBody {
  /** 操作（read=读窗口 / delete=删轮次 / clear=清空 / send=生成一轮；缺省 send） */
  op?: string;
  /** 实例 id */
  petId?: string;
  /** 用户正文 */
  text?: string;
  /** 图片 base64（可选；落盘为 sha256 引用后随本轮派发） */
  attachmentBase64?: string;
  /** 图片扩展名（与 attachmentBase64 配对） */
  ext?: string;
  /** 读记忆窗口的轮数（0-200） */
  rounds?: number;
  /** 待删轮次 ts 列表 */
  tsList?: number[];
  /** 存活实例清单（残留清理） */
  alivePetIds?: string[];
}

/** 对话通道响应体 */
export interface PetApiChatResponse {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 回复正文 */
  text?: string;
  /** 回复动作 */
  action?: string;
  /** 回复配图 */
  image?: string;
  /** 记忆消息 */
  messages?: PetChatMemoryMessage[];
  /** 残留实例 id */
  petIds?: string[];
}

/** 请求上下文（op 由调用方在 body 指定，POST 单一入口） */
type PetApiChatProps = LogicFuncProps<unknown, PetApiChatBody>;

/** 收窄非空字符串 */
const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** 收窄 ts 列表 */
const asNumberList = (value: unknown): number[] =>
  Array.isArray(value)
    ? value.filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
    : [];

/** 按轮数裁剪记忆（user 为轮边界；0=不带） */
export const trimMemoryByRounds = (
  messages: readonly PetChatMemoryMessage[],
  rounds: number,
): PetChatMemoryMessage[] => {
  if (rounds <= 0) {
    return [];
  }
  /** 用户轮下标 */
  const userIndices = messages
    .map((item, index) => (item.role === 'user' ? index : -1))
    .filter((index) => index >= 0);
  if (userIndices.length === 0) {
    return [];
  }
  if (rounds >= userIndices.length) {
    return [...messages];
  }
  return messages.slice(userIndices[userIndices.length - rounds]);
};

/** 由 base64 保存图片附件（失败返回 null） */
const saveAttachmentFromBase64 = async (
  dataBase64: string,
  ext: string,
): Promise<{ attachmentId: string; relPath: string; sha256: string } | null> => {
  try {
    /** 字节 */
    const data = new Uint8Array(Buffer.from(dataBase64, 'base64'));
    if (data.byteLength === 0) {
      return null;
    }
    /** 保存入参 */
    const input: PetAttachmentSaveInput = { data, ext };
    const saved = await savePetAttachment(input);
    if (!saved.ok) {
      return null;
    }
    return { attachmentId: saved.attachmentId, relPath: saved.relPath, sha256: saved.sha256 };
  } catch {
    return null;
  }
};

/** /ai/petApi/chat 入口（按 op 分派；缺省为生成一轮） */
export default async (requestData: PetApiChatProps): Promise<PetApiChatResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 操作名 */
  const op = asText(body.op) || 'send';
  /** 目标实例 */
  const petId = asText(body.petId) || 'main';

  if (op === 'read') {
    /** 记忆窗口 */
    const messages = listPetMemory(petId);
    if (typeof body.rounds === 'number') {
      return { ok: true, messages: trimMemoryByRounds(messages, body.rounds) };
    }
    return { ok: true, messages };
  }

  if (op === 'clear') {
    clearPetMemory(petId);
    return { ok: true };
  }

  if (op === 'delete') {
    /** 待删 ts */
    const tsList = asNumberList(body.tsList);
    if (tsList.length === 0) {
      return { ok: false, error: 'invalid-ts-list' };
    }
    deletePetMemoryPairs(petId, tsList);
    return { ok: true };
  }

  if (op !== 'send') {
    return { ok: false, error: 'invalid-op' };
  }
  /** 用户正文 */
  const text = asText(body.text);
  if (!text) {
    return { ok: false, error: 'invalid-text' };
  }
  /** 附件引用（可选） */
  let attachment: { attachmentId: string; relPath: string; sha256: string; kind: 'image_ref' } | null =
    null;
  /** base64 图片 */
  const attachmentBase64 = asText(body.attachmentBase64);
  if (attachmentBase64) {
    /** 扩展名（缺省 png） */
    const ext = asText(body.ext) || 'png';
    const saved = await saveAttachmentFromBase64(attachmentBase64, ext);
    if (!saved) {
      return { ok: false, error: 'invalid-attachment' };
    }
    attachment = { ...saved, kind: 'image_ref' };
  }
  /** 渲染层执行一轮（写入记忆与气泡） */
  const reply = await requestPetApiReply(
    {
      petId,
      type: 'say',
      text,
      chat: true,
      ...(attachment ? { attachment } : {}),
    },
    CHAT_TIMEOUT_MS,
  );
  if (!reply.ok) {
    return { ok: false, error: reply.error ?? 'chat-failed' };
  }
  return {
    ok: true,
    text: typeof reply.text === 'string' ? reply.text : '',
    ...(typeof reply.action === 'string' && reply.action ? { action: reply.action } : {}),
    ...(typeof reply.image === 'string' && reply.image ? { image: reply.image } : {}),
  };
};

/** 记忆残留子动作（op=residual 读 / residual-clear 清） */
export const handleChatMemory = async (
  requestData: PetApiChatProps,
): Promise<PetApiChatResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 操作名 */
  const op = asText(body.op) || 'residual';
  /** 存活实例 */
  const alivePetIds = Array.isArray(body.alivePetIds)
    ? (body.alivePetIds as unknown[]).filter((item): item is string => typeof item === 'string')
    : [];
  if (op === 'residual-clear') {
    clearResidualMemory(alivePetIds);
    return { ok: true };
  }
  return { ok: true, petIds: listResidualMemory(alivePetIds) };
};
