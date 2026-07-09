/**
 * 执行审批模块 - 统一导出
 */
export { ExecApprovalManager, getApprovalManager } from './manager';
export type {
  ExecApprovalDecision,
  ExecApprovalEvent,
  ExecApprovalEventType,
  ExecApprovalQueueState,
  ExecApprovalRequest,
  ExecApprovalRequestPayload,
  ExecApprovalResolved,
} from './types';
