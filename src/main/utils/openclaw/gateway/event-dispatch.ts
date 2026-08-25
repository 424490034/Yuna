import { GatewayEventType, type JsonRpcNotification } from './protocol';
import { logger } from '../utils/logger';
import { getApprovalManager } from '../approval/manager';
import { normalizeGatewayChatRuntimeEvent } from './chat-runtime-events';

type GatewayEventEmitter = {
  emit: (event: string, payload: unknown) => boolean;
};

export function dispatchProtocolEvent(
  emitter: GatewayEventEmitter,
  event: string,
  payload: unknown,
): void {
  switch (event) {
    case 'tick':
      break;
    case 'chat':
      emitter.emit('chat:message', { message: payload });
      break;
    case 'agent': {
      // v0.5.3: agent 事件只走 chat:runtime-event，避免再 emit 'notification'
      // 造成渲染进程重复处理（normalizeGatewayChatRuntimeEvent 已覆盖 agent 渠道分发）
      const normalizedRuntimeEvent = normalizeGatewayChatRuntimeEvent(payload);
      if (normalizedRuntimeEvent) {
        emitter.emit('chat:runtime-event', normalizedRuntimeEvent);
      }
      break;
    }
    case 'channel.status':
      emitter.emit('channel:status', payload as { channelId: string; status: string });
      if (typeof payload === 'object' && payload !== null) {
        const maybeEmitter = emitter as GatewayEventEmitter & {
          recordPresence?: (value: unknown) => void;
        };
        maybeEmitter.recordPresence?.(payload);
      }
      break;
    case 'channel.status_changed':
      emitter.emit('channel:status', payload as { channelId: string; status: string });
      break;
    // info 恢复就绪/健康/在场事件路由：manager 监听 gateway:ready 等事件驱动
    // gatewayReady 状态与 capability 记录，缺失路由会导致链路整体失效
    case 'gateway.ready':
    case 'ready':
      emitter.emit('gateway:ready', payload);
      break;
    case 'health':
      emitter.emit('gateway:health', payload);
      break;
    case 'presence':
      emitter.emit('gateway:presence', payload);
      break;
    case 'exec.approval.requested': {
      const approvalManager = getApprovalManager();
      approvalManager.handleRequested(payload as import('../approval/types').ExecApprovalRequest);
      emitter.emit('notification', { method: event, params: payload });
      break;
    }
    case 'exec.approval.resolved': {
      const approvalManager = getApprovalManager();
      approvalManager.handleResolved(payload as import('../approval/types').ExecApprovalResolved);
      emitter.emit('notification', { method: event, params: payload });
      break;
    }
    default:
      emitter.emit('notification', { method: event, params: payload });
      if (event === 'gateway.status_changed' && typeof payload === 'object' && payload !== null) {
        const maybeEmitter = emitter as GatewayEventEmitter & {
          recordOpenClawStatus?: (value: unknown) => void;
        };
        maybeEmitter.recordOpenClawStatus?.(payload);
      }
  }
}

export function dispatchJsonRpcNotification(
  emitter: GatewayEventEmitter,
  notification: JsonRpcNotification,
): void {
  if (notification.method === 'agent') {
    // v0.5.3: agent 方法走 chat:runtime-event，不重复 emit 'notification'
    const normalized = normalizeGatewayChatRuntimeEvent(notification.params);
    if (normalized) {
      emitter.emit('chat:runtime-event', normalized);
    }
  } else {
    emitter.emit('notification', notification);
  }
  switch (notification.method) {
    case 'agent':
      // 已在上方 chat:runtime-event 处理；跳过下方分支避免重复 emit
      break;
    case GatewayEventType.CHANNEL_STATUS_CHANGED:
      emitter.emit('channel:status', notification.params as { channelId: string; status: string });
      break;
    case GatewayEventType.MESSAGE_RECEIVED:
      emitter.emit('chat:message', notification.params as { message: unknown });
      break;
    case GatewayEventType.ERROR: {
      const errorData = notification.params as { message?: string };
      emitter.emit('error', new Error(errorData.message || 'Gateway error'));
      break;
    }
    default:
      logger.debug(`Unknown Gateway notification: ${notification.method}`);
  }
}
