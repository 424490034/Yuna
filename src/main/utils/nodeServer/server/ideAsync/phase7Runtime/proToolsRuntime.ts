/**
 * 专业工具域写入动作 — 任务服务缓存、提交、取消与拒绝结果的结构化映射。
 */

import {
  createProToolJobService,
  type ProToolJobService,
  type ProToolJobSnapshot,
} from '../../../../aiRuntime/ide/proTools/proToolJobServiceCore';
import { createProToolRegistry } from '../../../../aiRuntime/ide/proTools/proToolRegistryCore';
import { readProToolSubmitInput } from './proToolsInput';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
} from './types';
import { readRequiredString } from './support';

/** 按配置签名缓存的任务服务 */
const jobServices = new Map<string, ProToolJobService>();
/** 任务标识到所属服务的映射 */
const jobOwners = new Map<string, ProToolJobService>();

/** 获取或创建任务服务 */
function getJobService(signature: string, input: ReturnType<typeof readProToolSubmitInput>): ProToolJobService {
  /** 已缓存的服务 */
  const cached = jobServices.get(signature);
  if (cached) {
    return cached;
  }
  /** 显式注册表 */
  const registry = createProToolRegistry({ config: input.config, env: {} });
  /** 新建任务服务 */
  const created = createProToolJobService({
    registry,
    policy: input.policy,
    env: {},
    maxConcurrent: 2,
    maxHistory: 50,
  });
  jobServices.set(signature, created);
  return created;
}

/** 把被拒绝的任务映射为结构化失败 */
function rejectJob(snapshot: ProToolJobSnapshot): never {
  /** 失败代码 */
  const code = snapshot.failure?.code;
  /** 失败原因 */
  const reason = snapshot.failure?.reason ?? `pro tool job rejected: ${snapshot.tool}`;
  if (code === 'invalid_request') {
    throw new Phase7RuntimeDomainError('invalid-payload', reason);
  }
  throw new Phase7RuntimeDomainError('denied', reason);
}

/** 提交专业工具任务 */
function submitJob(context: Phase7DomainContext): Record<string, unknown> {
  /** 已校验的提交输入 */
  const input = readProToolSubmitInput(context.payload);
  /** 服务配置签名 */
  const signature = JSON.stringify([input.config, input.policy]);
  /** 任务服务 */
  const service = getJobService(signature, input);
  /** 提交后的任务快照 */
  const snapshot = service.submit({
    tool: input.tool,
    args: input.args,
    cwd: input.cwd,
    timeoutMs: input.timeoutMs,
    maxOutputBytes: input.maxOutputBytes,
    network: input.network,
    ...(input.env === undefined ? {} : { env: input.env }),
    ...(input.writePaths === undefined ? {} : { writePaths: input.writePaths }),
  });
  jobOwners.set(snapshot.id, service);
  if (snapshot.status === 'rejected') {
    rejectJob(snapshot);
  }
  return { domain: 'proTools', job: snapshot };
}

/** 取消专业工具任务 */
async function cancelJob(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 任务标识 */
  const jobId = readRequiredString(context.payload, 'jobId');
  /** 所属任务服务 */
  const service = jobOwners.get(jobId);
  if (!service) {
    throw new Phase7RuntimeDomainError('invalid-payload', `unknown pro tool job: ${jobId}`);
  }
  /** 取消后的任务快照 */
  const snapshot = await service.cancel(jobId);
  if (!snapshot) {
    jobOwners.delete(jobId);
    throw new Phase7RuntimeDomainError('invalid-payload', `unknown pro tool job: ${jobId}`);
  }
  return { domain: 'proTools', job: snapshot };
}

/** 专业工具写入动作表 */
export const proToolsWriteActions: Record<string, Phase7DomainAction> = {
  submit: submitJob,
  cancel: cancelJob,
};
