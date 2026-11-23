/**
 * 反汇编域：dsm 三后端 API、裸二进制元数据与显式分析视图。
 * 后端按 disassembler.backend 解析；无可用后端时明确降级。
 */

import {
  DsmService,
  DisasmBinaryError,
  DisasmDatabaseError,
  DisasmInvalidRequestError,
  DisasmUnavailableError,
  normalizeDisassemblerSettings,
  resolveDefaultStoreRoot,
} from '../../../../aiRuntime/ide/disasm';
import { Phase7RuntimeDomainError, type Phase7DomainAction, type Phase7DomainContext, type Phase7DomainDefinition } from './types';
import { isRecord, readOptionalString } from './support';

/** 当前活跃反汇编服务 */
let activeService: { key: string; service: DsmService } | null = null;

/** 把反汇编错误映射为结构化域名错误 */
function mapDisasmError(error: unknown): never {
  if (error instanceof DisasmInvalidRequestError || error instanceof DisasmBinaryError) {
    throw new Phase7RuntimeDomainError('invalid-payload', error.message);
  }
  if (error instanceof DisasmUnavailableError) {
    throw new Phase7RuntimeDomainError('disabled', error.message);
  }
  if (error instanceof DisasmDatabaseError) {
    throw new Phase7RuntimeDomainError(
      error.code === 'database-busy' ? 'denied' : 'invalid-payload',
      error.message,
    );
  }
  throw error;
}

/** 从 payload 读取设置与服务位置 */
function readServiceConfig(payload: Record<string, unknown>): {
  settings: ReturnType<typeof normalizeDisassemblerSettings>;
  storeRoot: string;
  cwd: string;
} {
  const rawSettings = isRecord(payload.settings) ? payload.settings : payload;
  const settings = normalizeDisassemblerSettings(rawSettings);
  const storeRoot = readOptionalString(payload, 'storeRoot') ?? resolveDefaultStoreRoot();
  const cwd = readOptionalString(payload, 'cwd') ?? process.cwd();
  return { settings, storeRoot, cwd };
}

/** 获取或重建服务 */
function ensureService(payload: Record<string, unknown>): DsmService {
  const config = readServiceConfig(payload);
  const key = JSON.stringify(config);
  if (activeService && activeService.key === key) {
    return activeService.service;
  }
  const previous = activeService;
  activeService = null;
  if (previous) {
    void previous.service.host.dispose().catch(() => undefined);
  }
  const service = new DsmService(config);
  activeService = { key, service };
  return service;
}

/** 统一执行 dsm 动作 */
async function runAction(
  context: Phase7DomainContext,
  action: string,
): Promise<unknown> {
  try {
    const service = ensureService(context.payload);
    return await service.invoke({ ...context.payload, action });
  } catch (error) {
    return mapDisasmError(error);
  }
}

/** 状态与健康检查 */
function readStatus(context: Phase7DomainContext): Record<string, unknown> {
  try {
    const service = ensureService(context.payload);
    return { domain: 'disasm', ...service.status() };
  } catch (error) {
    return mapDisasmError(error);
  }
}

/** 返回 dsm 命名空间源码 */
function readPrelude(): Record<string, unknown> {
  const service = new DsmService({
    settings: normalizeDisassemblerSettings(undefined),
  });
  return { domain: 'disasm', ...service.prelude() };
}

/** 释放全部数据库 */
async function resetService(): Promise<Record<string, unknown>> {
  const previous = activeService;
  activeService = null;
  if (previous) {
    await previous.service.host.dispose();
  }
  return { domain: 'disasm', reset: previous !== null };
}

/** 反汇编动作映射 */
const disasmActions: Record<string, Phase7DomainAction> = {
  status: readStatus,
  health: readStatus,
  prelude: readPrelude,
  reset: resetService,
  open: (context) => runAction(context, 'open'),
  list: (context) => runAction(context, 'list'),
  get: (context) => runAction(context, 'get'),
  view: (context) => runAction(context, 'view'),
  exec: (context) => runAction(context, 'exec'),
  rename: (context) => runAction(context, 'rename'),
  comment: (context) => runAction(context, 'comment'),
  setType: (context) => runAction(context, 'setType'),
  makeFunction: (context) => runAction(context, 'makeFunction'),
  save: (context) => runAction(context, 'save'),
  close: (context) => runAction(context, 'close'),
  handle: (context) => runAction(context, 'handle'),
  read: (context) => runAction(context, 'read'),
};

/** 反汇编域定义 */
export const disasmDomain: Phase7DomainDefinition = { actions: disasmActions };
