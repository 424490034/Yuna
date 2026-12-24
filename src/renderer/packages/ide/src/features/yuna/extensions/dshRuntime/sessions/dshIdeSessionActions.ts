/** IDE 已有会话动作到 DSH 公开 session 契约的严格适配。 */
import type {
  DshRemoteResult, DshSessionGenerationOwner,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

/** 动作层只依赖真实 IDE IPC 通道。 */
export interface DshIdeSessionActionHost {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** 当前 IDE 可执行的队列动作；仅文本编辑可改变队列内容。 */
type QueueAction =
  | { readonly kind: 'edit'; readonly content: readonly { readonly type: 'text'; readonly text: string }[] }
  | { readonly kind: 'remove' }
  | { readonly kind: 'steer' };

/** 判断未知值是否为普通记录。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 构造稳定的远调用失败。 */
function failure<T>(code: string, message: string): DshRemoteResult<T> {
  return { ok: false, error: { code, message: message.slice(0, 500) } };
}

/** 代际令牌必须属于当前会话且尚未退休。 */
function isLiveOwner(sessionId: string, owner: DshSessionGenerationOwner): boolean {
  return owner.sessionId === sessionId && owner.isLive();
}

/** 保留主进程业务错误码，并拒绝把异常响应当作成功。 */
function readFailure(value: unknown, fallbackCode: string): DshRemoteResult<never> | null {
  if (!isRecord(value) || value.ok !== false) return null;
  const code = typeof value.error === 'string' && value.error.trim()
    ? value.error.trim()
    : fallbackCode;
  const message = typeof value.message === 'string' && value.message.trim()
    ? value.message
    : code;
  return failure(code, message);
}

/** 将通道抛错约束为公开失败结果，原始异常不会泄漏为未处理拒绝。 */
function channelFailure<T>(error: unknown, fallbackCode: string): DshRemoteResult<T> {
  return failure(fallbackCode, error instanceof Error ? error.message : String(error));
}

/** 严格解码标准 base64，拒绝空白、非法字符和非规范填充位。 */
function decodeBase64(value: string): Uint8Array | null {
  if (value.length === 0 || value.length % 4 !== 0
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    return null;
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const output = new Uint8Array(value.length / 4 * 3 - padding);
  let offset = 0;
  for (let index = 0; index < value.length; index += 4) {
    const a = alphabet.indexOf(value[index] ?? '');
    const b = alphabet.indexOf(value[index + 1] ?? '');
    const c = value[index + 2] === '=' ? 0 : alphabet.indexOf(value[index + 2] ?? '');
    const d = value[index + 3] === '=' ? 0 : alphabet.indexOf(value[index + 3] ?? '');
    if (a < 0 || b < 0 || c < 0 || d < 0) return null;
    if (value[index + 2] === '=' && (b & 0x0f) !== 0) return null;
    if (value[index + 2] !== '=' && value[index + 3] === '=' && (c & 0x03) !== 0) return null;
    output[offset] = (a << 2) | (b >> 4);
    offset += 1;
    if (value[index + 2] !== '=') {
      output[offset] = ((b & 0x0f) << 4) | (c >> 2);
      offset += 1;
    }
    if (value[index + 3] !== '=' && value[index + 2] !== '=') {
      output[offset] = ((c & 0x03) << 6) | d;
      offset += 1;
    }
  }
  return offset === output.length ? output : null;
}

/** 校验官方图片引用中主进程可据以验证存储事实的字段。 */
function isAttachmentRequest(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || typeof value.attachmentId !== 'string' || !value.attachmentId.trim()
    || typeof value.bytes !== 'number' || !Number.isSafeInteger(value.bytes) || value.bytes <= 0
    || typeof value.mediaType !== 'string'
    || !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(value.mediaType)
    || typeof value.width !== 'number' || !Number.isSafeInteger(value.width) || value.width <= 0
    || typeof value.height !== 'number' || !Number.isSafeInteger(value.height) || value.height <= 0) {
    return false;
  }
  return true;
}

/** 校验并归一化 DSH 官方队列动作，未知字段和附件编辑均在入口拒绝。 */
function parseQueueAction(value: unknown): QueueAction | null {
  if (!isRecord(value) || typeof value.kind !== 'string') return null;
  if (value.kind === 'remove' || value.kind === 'steer') {
    return Object.keys(value).length === 1 ? { kind: value.kind } : null;
  }
  if (value.kind !== 'edit' || Object.keys(value).length !== 2 || !Array.isArray(value.content)
    || value.content.length === 0) return null;
  const content: { readonly type: 'text'; readonly text: string }[] = [];
  for (const block of value.content) {
    if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string'
      || Object.keys(block).length !== 2) return null;
    content.push({ type: 'text', text: block.text });
  }
  return content.some(block => block.text.trim().length > 0) ? { kind: 'edit', content } : null;
}

/** 将 IDE 现有会话能力接入公开 driver 动作。 */
export class DshIdeSessionActions {
  constructor(
    private readonly sessionId: string,
    private readonly host: DshIdeSessionActionHost,
  ) {}

  /** 读取主进程签发的附件身份；返回经存储校验的引用和真实字节。 */
  async readAttachment(
    attachment: unknown,
    owner: DshSessionGenerationOwner,
  ): Promise<DshRemoteResult<{ attachment: unknown; data: Uint8Array }>> {
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    if (!isAttachmentRequest(attachment)) return failure('invalid-attachment-request', 'invalid attachment reference');
    let response: unknown;
    try {
      response = await this.host.invoke('dsh:readAttachment', { attachment });
    } catch (error: unknown) {
      return channelFailure(error, 'attachment-read-failed');
    }
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    const remoteFailure = readFailure(response, 'attachment-read-failed');
    if (remoteFailure) return remoteFailure;
    if (!isRecord(response) || response.ok !== true || !isRecord(response.attachment)
      || typeof response.data !== 'string' || Object.keys(response).length !== 3) {
      return failure('invalid-attachment-response', 'attachment response is malformed');
    }
    const verified = response.attachment;
    const data = decodeBase64(response.data);
    if (!isAttachmentRequest(verified) || verified.attachmentId !== attachment.attachmentId
      || verified.bytes !== attachment.bytes || verified.mediaType !== attachment.mediaType
      || data === null || data.byteLength !== verified.bytes) {
      return failure('invalid-attachment-response', 'verified attachment does not match its bytes');
    }
    return { ok: true, value: { attachment: verified, data } };
  }

  /** 将 edit/remove/steer 映射到 IDE 队列动作，并保留主进程拒绝原因。 */
  async updateQueue(
    itemId: string,
    action: unknown,
    owner: DshSessionGenerationOwner,
  ): Promise<DshRemoteResult<{ accepted: true }>> {
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    const parsed = parseQueueAction(action);
    if (!itemId.trim() || parsed === null) return failure('gateway/bad-request', 'invalid queue action');
    let response: unknown;
    try {
      response = await this.host.invoke('queue:update', { threadId: this.sessionId, itemId, action: parsed });
    } catch (error: unknown) {
      return channelFailure(error, 'queue-update-failed');
    }
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    const remoteFailure = readFailure(response, 'queue-update-failed');
    if (remoteFailure) return remoteFailure;
    return isRecord(response) && response.ok === true && response.accepted === true
      ? { ok: true, value: { accepted: true } }
      : failure('invalid-queue-response', 'queue update was not accepted');
  }

  /** 使用 IDE 全量中止链路停止当前轮，并保留待发工作。 */
  async cancel(owner: DshSessionGenerationOwner): Promise<DshRemoteResult<{ accepted: true }>> {
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    let response: unknown;
    try {
      response = await this.host.invoke('chat:abort', this.sessionId);
    } catch (error: unknown) {
      return channelFailure(error, 'session-cancel-failed');
    }
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    const remoteFailure = readFailure(response, 'session-cancel-failed');
    if (remoteFailure) return remoteFailure;
    return isRecord(response) && response.ok === true && response.accepted !== false
      ? { ok: true, value: { accepted: true } }
      : failure('invalid-cancel-response', 'session cancel was not accepted');
  }

  /** 重命名复用 IDE 线程 RPC，并逐字保留实际持久化标题与事件序号。 */
  async rename(
    title: string,
    owner: DshSessionGenerationOwner,
  ): Promise<DshRemoteResult<{ title: string; seq: number }>> {
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    let response: unknown;
    try {
      response = await this.host.invoke('threads:rename', this.sessionId, title);
    } catch (error: unknown) {
      return channelFailure(error, 'session-rename-failed');
    }
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    const remoteFailure = readFailure(response, 'session-rename-failed');
    if (remoteFailure) return remoteFailure;
    if (!isRecord(response) || response.ok !== true || typeof response.title !== 'string'
      || typeof response.seq !== 'number' || !Number.isSafeInteger(response.seq) || response.seq < 0) {
      return failure('invalid-rename-response', 'rename response is malformed');
    }
    return { ok: true, value: { title: response.title, seq: response.seq } };
  }

  /** 将完整命令行交给真实命令分发入口，并仅在代际仍有效时回传匹配结果。 */
  async command(
    line: unknown,
    owner: DshSessionGenerationOwner,
  ): Promise<DshRemoteResult<{ matched: boolean }>> {
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    if (typeof line !== 'string') {
      return failure('gateway/bad-request', 'command line must be a string');
    }
    let response: unknown;
    try {
      response = await this.host.invoke('dsh:executeSessionCommand', {
        threadId: this.sessionId,
        line,
      });
    } catch (error: unknown) {
      return channelFailure(error, 'session-command-failed');
    }
    if (!isLiveOwner(this.sessionId, owner)) {
      return failure('session-generation-stale', 'session generation is no longer live');
    }
    const remoteFailure = readFailure(response, 'session-command-failed');
    if (remoteFailure) return remoteFailure;
    if (!isRecord(response) || response.ok !== true || typeof response.matched !== 'boolean'
      || Object.keys(response).length !== 2) {
      return failure('invalid-command-response', 'command response is malformed');
    }
    return { ok: true, value: { matched: response.matched } };
  }
}
