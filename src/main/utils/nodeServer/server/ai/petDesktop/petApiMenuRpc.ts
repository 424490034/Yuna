/**
 * petApiMenuRpc — 对外 API 第三方菜单通道。
 *
 * POST/DELETE 维护注册表（按 owner 整体覆盖 / 幂等清除），
 * POST menu/events 读取即消费（wait 长轮询），与渲染层 pet:menu-items 推送对接。
 */
import type { LogicFuncProps } from '../../../router';
import { asText } from '../../../../petDesktop/petApiGuard';
import {
  clearPetApiMenu,
  drainPetApiMenuEvents,
  registerPetApiMenu,
  waitPetApiMenuEvents,
  type PetApiMenuClickEvent,
} from '../../../../petDesktop/petApiMenu';

/** 事件长轮询默认上限（毫秒） */
const DEFAULT_WAIT_MS = 8_000;
/** 事件长轮询最大上限（毫秒） */
const MAX_WAIT_MS = 30_000;

/** 请求体 */
interface PetApiMenuBody {
  /** 操作（item=注册/清除；events=读取点击） */
  op?: string;
  /** 注册方唯一标识 */
  owner?: string;
  /** 菜单文案清单（注册） */
  labels?: string[];
  /** 是否清除（注册通道的删除语义） */
  remove?: boolean;
  /** 是否挂起等待（events 长轮询） */
  wait?: boolean;
  /** 等待上限（events，毫秒） */
  timeoutMs?: number;
}

/** 响应体 */
export interface PetApiMenuResponse {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 点击事件（events） */
  events?: PetApiMenuClickEvent[];
}

type PetApiMenuProps = LogicFuncProps<unknown, PetApiMenuBody>;

/** 收窄文案清单（丢弃非字符串与空串） */
const asLabels = (value: unknown): string[] =>
  Array.isArray(value)
    ? (value as unknown[]).filter((item): item is string => typeof item === 'string')
    : [];

/** /ai/petApi/menu 统一入口（按 op 分派） */
export default async (requestData: PetApiMenuProps): Promise<PetApiMenuResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 操作名（缺省 item） */
  const op = asText(body.op) || 'item';
  /** 注册方标识 */
  const owner = asText(body.owner);

  if (op === 'events') {
    if (!owner) {
      return { ok: false, error: 'invalid-owner' };
    }
    // info wait 为真时按上限挂起（有事件立即返回），否则直接取当前队列
    if (body.wait === true) {
      /** 等待上限 */
      const timeoutMs = Math.min(
        Math.max(typeof body.timeoutMs === 'number' ? body.timeoutMs : DEFAULT_WAIT_MS, 0),
        MAX_WAIT_MS,
      );
      return { ok: true, events: await waitPetApiMenuEvents(owner, timeoutMs) };
    }
    return { ok: true, events: drainPetApiMenuEvents(owner) };
  }

  if (op !== 'item') {
    return { ok: false, error: 'invalid-op' };
  }
  if (!owner) {
    return { ok: false, error: 'invalid-owner' };
  }
  // info remove 为真或文案为空即整体清除（幂等）
  if (body.remove === true) {
    clearPetApiMenu(owner);
    return { ok: true };
  }
  registerPetApiMenu(owner, asLabels(body.labels));
  return { ok: true };
};
