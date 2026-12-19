/** DSH 官方文件上传服务与 IDE 持久附件之间的运行时桥。 */

import { readYunaAttachmentByIdentity } from '../../../../../nodeServer/server/ideAsync/yunaComposerAttachmentRegistry';
import { getYunaAttachmentDir } from '../../../../../nodeServer/server/ideAsync/yunaImageAttachmentCore';
import { getDshAgentFacade, getDshBoundRootContext } from './dshSessionCompat';

/** 上传桥对 RPC 层暴露的稳定错误。 */
export class DshFileUploadError extends Error {
  readonly code:
    | 'invalid-file-upload-request'
    | 'attachment-not-found'
    | 'dsh-root-unavailable'
    | 'dsh-agent-unavailable'
    | 'dsh-agent-mismatch'
    | 'dsh-subagent-upload-forbidden'
    | 'dsh-file-upload-unavailable'
    | 'upload-aborted'
    | 'upload-request-conflict';

  constructor(code: DshFileUploadError['code'], message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'DshFileUploadError';
    this.code = code;
  }
}

/** 运行时官方上传服务的窄接口。 */
interface OfficialFileUploadsLike {
  upload(
    agent: unknown,
    request: { readonly data: string; readonly name?: string },
    signal: AbortSignal,
  ): Promise<unknown>;
}

/** 官方上传成功后返回的 receipt 与持久文件引用。 */
export interface YunaDshFileUploadResult {
  readonly receiptId: string;
  readonly file: unknown;
}

/** IDE 组合器传给 DSH 官方上传桥的输入。 */
export interface YunaDshFileUploadInput {
  readonly threadId: string;
  readonly cwd?: string | null;
  readonly attachmentId: string;
  readonly signal?: AbortSignal;
}

/** 按请求 ID 取消的一次 RPC 上传。 */
interface ActiveUpload {
  readonly controller: AbortController;
}

/** 渲染层请求 ID 到主进程取消控制器的登记表。 */
const activeUploads = new Map<string, ActiveUpload>();

/** 校验取消或将到达的取消并转为稳定错误。 */
function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DshFileUploadError('upload-aborted', 'DSH file upload was aborted');
  }
}

/** 从运行时根读取官方上传服务。 */
function readOfficialFileUploads(root: unknown): OfficialFileUploadsLike {
  let value: unknown;
  try {
    value = (root as Record<string, unknown>).fileUploads;
  } catch {
    value = undefined;
  }
  const upload = value && typeof (value as Record<string, unknown>).upload === 'function'
    ? (value as { upload: OfficialFileUploadsLike['upload'] }).upload.bind(value)
    : undefined;
  if (!upload) {
    throw new DshFileUploadError(
      'dsh-file-upload-unavailable',
      'Official DSH file upload service is unavailable',
    );
  }
  return { upload };
}

/** 读取并确认官方 agents 注册表中的对象与稳定门面是同一引用。 */
function assertOfficialAgent(root: unknown, threadId: string, facade: unknown): void {
  let agents: unknown;
  let getAgent: unknown;
  try {
    agents = (root as Record<string, unknown>).agents;
    getAgent = agents && typeof (agents as Record<string, unknown>).get === 'function'
      ? (agents as { get: (id: string) => unknown }).get.bind(agents)
      : undefined;
  } catch {
    getAgent = undefined;
  }
  if (!getAgent) {
    throw new DshFileUploadError('dsh-agent-unavailable', 'Official DSH agent registry is unavailable');
  }
  const registered = typeof getAgent === 'function' ? (getAgent as (id: string) => unknown)(threadId) : undefined;
  if (registered === undefined) {
    throw new DshFileUploadError('dsh-agent-unavailable', `DSH agent "${threadId}" is not registered`);
  }
  if (registered !== facade) {
    throw new DshFileUploadError('dsh-agent-mismatch', `DSH agent "${threadId}" identity mismatch`);
  }
}

/** 校验门面不是官方禁止上传的 subagent。 */
function assertUploadableAgent(facade: unknown): void {
  const session = (facade as { session?: { header?: { origin?: unknown } } }).session;
  if (session?.header?.origin === 'subagent') {
    throw new DshFileUploadError(
      'dsh-subagent-upload-forbidden',
      'DSH subagent conversations do not accept file uploads',
    );
  }
}

/** 执行一次官方普通文件上传，并保证取消后不把 receipt 交给调用方。 */
export async function uploadYunaDshFile(input: YunaDshFileUploadInput): Promise<YunaDshFileUploadResult> {
  const threadId = input.threadId.trim();
  const attachmentId = input.attachmentId.trim();
  if (!threadId || !attachmentId) {
    throw new DshFileUploadError('invalid-file-upload-request', 'threadId and attachmentId are required');
  }
  const signal = input.signal ?? new AbortController().signal;
  throwIfAborted(signal);

  const attachment = await readYunaAttachmentByIdentity(getYunaAttachmentDir(), attachmentId);
  if (!attachment) {
    throw new DshFileUploadError('attachment-not-found', 'The attachment identity is unavailable');
  }
  throwIfAborted(signal);

  const root = getDshBoundRootContext();
  if (!root) {
    throw new DshFileUploadError('dsh-root-unavailable', 'DSH plugin root context is unavailable');
  }
  const facade = getDshAgentFacade(threadId, input.cwd);
  assertOfficialAgent(root, threadId, facade);
  assertUploadableAgent(facade);
  const fileUploads = readOfficialFileUploads(root);

  try {
    const result = await fileUploads.upload(
      facade,
      { data: attachment.bytes.toString('base64'), name: attachment.name },
      signal,
    );
    throwIfAborted(signal);
    if (!result || typeof result !== 'object') {
      throw new Error('Official DSH file upload returned an invalid result');
    }
    const record = result as Record<string, unknown>;
    if (typeof record.receiptId !== 'string' || record.receiptId.length === 0 || !record.file || typeof record.file !== 'object') {
      throw new Error('Official DSH file upload returned an invalid result');
    }
    return { receiptId: record.receiptId, file: record.file };
  } catch (error) {
    if (signal.aborted || (error instanceof DshFileUploadError && error.code === 'upload-aborted')) {
      throw new DshFileUploadError('upload-aborted', 'DSH file upload was aborted', { cause: error });
    }
    throw error;
  }
}

/** RPC 入口：登记请求并执行，可用同一 requestId 取消。 */
export async function uploadYunaDshFileRequest(input: {
  requestId: string;
  threadId: string;
  cwd?: string | null;
  attachmentId: string;
}): Promise<YunaDshFileUploadResult> {
  const requestId = input.requestId.trim();
  if (!requestId) {
    throw new DshFileUploadError('invalid-file-upload-request', 'requestId is required');
  }
  if (activeUploads.has(requestId)) {
    throw new DshFileUploadError('upload-request-conflict', `Upload request "${requestId}" already exists`);
  }
  const active: ActiveUpload = { controller: new AbortController() };
  activeUploads.set(requestId, active);
  try {
    return await uploadYunaDshFile({ ...input, signal: active.controller.signal });
  } finally {
    if (activeUploads.get(requestId) === active) activeUploads.delete(requestId);
  }
}

/** RPC 取消入口；未知 ID 幂等，避免组件卸载与超时重复取消相互干扰。 */
export function cancelYunaDshFileUploadRequest(requestId: string): boolean {
  const active = activeUploads.get(requestId.trim());
  if (!active) return false;
  active.controller.abort(new Error('DSH file upload cancelled by renderer'));
  return true;
}
