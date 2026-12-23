/** 后台提交桥：把 DSH prompt 直接送入 IDE 现有队列或 steer 通道。 */
import type { UserMessagePart } from '../../../../../../../agent-chat/src/utils/messageParts';
import { DshPromptContentError, mapDshPromptContent, normalizeDshPromptContent } from './dshPromptContent';
import { DshIdeSubmissionWatcher, type DshIdeSubmissionObservationHost } from './dshIdeSubmissionWatcher';
import type {
  DshPendingSubmissionPlacement, DshRemoteResult, DshSessionDriver, DshSessionPromptDriverRequest,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

interface DshIdeSubmissionBridgeOptions {
  readonly sessionId: string;
  readonly host: DshIdeSubmissionObservationHost;
}

interface DshIdeSubmissionSubmitInput extends DshSessionPromptDriverRequest {
  readonly identity: string | undefined;
}

const FAILURE_MESSAGE_LIMIT = 500;
const COMPLETED_REQUEST_LIMIT = 256;

/** 提交去重必须同时绑定请求身份和展示位置。 */
function submissionKey(requestId: string, placement: DshPendingSubmissionPlacement): string {
  return `${requestId}\u0000${placement}`;
}

/** 将宿主通道异常收束为稳定的公开错误。 */
function remoteFailure<T>(code: string, message: string): DshRemoteResult<T> {
  return { ok: false, error: { code, message: message.slice(0, FAILURE_MESSAGE_LIMIT) } };
}

/** 解析 RPC 失败响应，保留宿主给出的业务错误码。 */
function readRemoteFailure(
  value: unknown,
  fallbackCode: string,
): Extract<DshRemoteResult<never>, { ok: false }> | null {
  if (!value || typeof value !== 'object') return null;
  const result = value as Record<string, unknown>;
  if (result.ok !== false) return null;
  const code = typeof result.error === 'string' && result.error.trim() ? result.error.trim() : fallbackCode;
  const message = typeof result.message === 'string' && result.message.trim() ? result.message : code;
  return { ok: false, error: { code, message: message.slice(0, FAILURE_MESSAGE_LIMIT) } };
}

/** 校验宿主是否明确接受本次通道操作。 */
function isAcceptedResponse(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && (value as Record<string, unknown>).ok === true);
}

/** 后台提交桥实现稳定 driver 的 prompt 与 watchSubmission。 */
export class DshIdeSubmissionBridge {
  readonly watcher: DshIdeSubmissionWatcher;
  private readonly pending = new Map<string, Promise<DshRemoteResult<{ accepted: true }>>>();
  private readonly succeeded = new Map<string, DshRemoteResult<{ accepted: true }>>();

  constructor(private readonly options: DshIdeSubmissionBridgeOptions) {
    this.watcher = new DshIdeSubmissionWatcher(options.sessionId, options.host);
  }

  /** 提交完整 prompt；显式身份只允许并发合并和成功幂等，失败后允许重试。 */
  prompt(request: DshSessionPromptDriverRequest): Promise<DshRemoteResult<{ accepted: true }>> {
    const identity = request.requestId?.length ? request.requestId : undefined;
    if (identity === undefined) return this.submit({ ...request, identity });
    const key = submissionKey(identity, request.placement);
    const completed = this.succeeded.get(key);
    if (completed) {
      this.succeeded.delete(key);
      this.succeeded.set(key, completed);
      return Promise.resolve(completed);
    }
    const inFlight = this.pending.get(key);
    if (inFlight) return inFlight;
    const task = this.submit({ ...request, identity })
      .then(result => {
        if (result.ok) this.rememberCompleted(key, result);
        return result;
      })
      .finally(() => { this.pending.delete(key); });
    this.pending.set(key, task);
    return task;
  }

  dispose(): void {
    this.watcher.dispose();
    this.pending.clear();
    this.succeeded.clear();
  }

  private rememberCompleted(identity: string, result: DshRemoteResult<{ accepted: true }>): void {
    this.succeeded.set(identity, result);
    while (this.succeeded.size > COMPLETED_REQUEST_LIMIT) {
      const oldest = this.succeeded.keys().next().value;
      if (oldest === undefined) break;
      this.succeeded.delete(oldest);
    }
  }

  private async submit(input: DshIdeSubmissionSubmitInput): Promise<DshRemoteResult<{ accepted: true }>> {
    const { signal, owner, identity } = input;
    if (signal?.aborted) return remoteFailure('aborted', 'submission aborted');
    if (!owner.isLive()) return remoteFailure('session-generation-stale', 'session generation is no longer live');
    try {
      const normalized = normalizeDshPromptContent(input.content);
      const mapped = await mapDshPromptContent(normalized, {
        saveImage: image => this.saveImage(image, signal, owner),
      });
      if (signal?.aborted) return remoteFailure('aborted', 'submission aborted');
      if (!owner.isLive()) return remoteFailure('session-generation-stale', 'session generation is no longer live');
      const result = input.mode === 'steer'
        ? await this.steer(mapped, identity)
        : await this.enqueue(mapped, identity);
      if (!result.ok) return result;
      if (!owner.isLive()) return remoteFailure('session-generation-stale', 'session generation is no longer live');
      if (identity !== undefined) this.watcher.accepted(identity, input.placement);
      return result;
    } catch (error) {
      if (error instanceof DshPromptContentError) return remoteFailure(error.code, error.message);
      return remoteFailure('ide-session-prompt-failed', error instanceof Error ? error.message : String(error));
    }
  }

  private async saveImage(
    input: { readonly data: string; readonly mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; readonly fileName: string },
    signal: AbortSignal | undefined,
    owner: DshSessionPromptDriverRequest['owner'],
  ): Promise<unknown> {
    if (signal?.aborted) throw new DshPromptContentError('aborted', 'submission aborted');
    if (!owner.isLive()) throw new DshPromptContentError('session-generation-stale', 'session generation is no longer live');
    const response = await this.options.host.invoke('workspace:saveAttachment', {
      base64: input.data, fileName: input.fileName,
    });
    const failure = readRemoteFailure(response, 'saved-image-rejected');
    if (failure) throw new DshPromptContentError(failure.error.code, failure.error.message);
    if (!isAcceptedResponse(response)) {
      throw new DshPromptContentError('invalid-saved-image', 'attachment save was not accepted');
    }
    return response;
  }

  private async enqueue(
    mapped: { readonly parts: UserMessagePart[]; readonly text: string },
    requestId: string | undefined,
  ): Promise<DshRemoteResult<{ accepted: true }>> {
    const response = await this.options.host.invoke('queue:enqueue', {
      threadId: this.options.sessionId, text: mapped.text, parts: mapped.parts, dshRequestId: requestId,
    });
    const failure = readRemoteFailure(response, 'queue-enqueue-failed');
    if (failure) return failure;
    return isAcceptedResponse(response)
      ? { ok: true, value: { accepted: true } }
      : remoteFailure('queue-enqueue-failed', 'queue enqueue returned no acceptance');
  }

  private async steer(
    mapped: { readonly parts: UserMessagePart[]; readonly text: string },
    requestId: string | undefined,
  ): Promise<DshRemoteResult<{ accepted: true }>> {
    const response = await this.options.host.invoke('chat:steer', {
      threadId: this.options.sessionId, text: mapped.text, parts: mapped.parts, dshRequestId: requestId,
    });
    const failure = readRemoteFailure(response, 'steer-failed');
    if (failure) return failure;
    return isAcceptedResponse(response)
      ? { ok: true, value: { accepted: true } }
      : remoteFailure('steer-failed', 'steer returned no acceptance');
  }
}

/** 构造可挂入稳定会话驱动的后台提交能力。 */
export function createDshIdeSubmissionBridge(options: DshIdeSubmissionBridgeOptions): {
  readonly driver: Pick<DshSessionDriver, 'prompt' | 'watchSubmission'>;
  readonly watcher: DshIdeSubmissionWatcher;
  dispose(): void;
} {
  const bridge = new DshIdeSubmissionBridge(options);
  return {
    driver: {
      prompt: request => bridge.prompt(request),
      watchSubmission: target => bridge.watcher.watch(target),
    },
    watcher: bridge.watcher,
    dispose: () => bridge.dispose(),
  };
}
