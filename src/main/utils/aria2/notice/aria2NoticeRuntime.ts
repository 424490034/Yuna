import { aria2Logger } from '../../logger';
import {
  DownloadNoticeService,
  type DownloadNoticeServiceOptions,
} from './aria2NoticeService';
import type { EmitDownloadNotice } from './aria2TaskNoticeAggregator';
import {
  buildOperationPayload,
  type DownloadOperationNotice,
} from './aria2NoticeModel';

/** 服务启动参数（发送函数可缺省） */
export interface DownloadNoticeInitOptions
  extends Omit<DownloadNoticeServiceOptions, 'emit'> {
  /** 通知发送函数 */
  emit?: EmitDownloadNotice;
}

/** 当前运行中的通知服务 */
let activeService: DownloadNoticeService | null = null;

/** 经应用通知窗发送操作类通知（按需加载，避免主流程静态依赖通知窗模块） */
const emitOperationToApp = (payload: ReturnType<typeof buildOperationPayload>) => {
  if (payload.kind !== 'operation') {
    return;
  }
  void import('../../ElectronNotification')
    .then((module) => {
      module.winNotification({
        title: payload.title,
        body: payload.body || '下载任务状态已更新',
      });
    })
    .catch((error: unknown) => {
      aria2Logger.warn(
        '[Aria2-Notice] 应用通知发送失败:',
        error instanceof Error ? error.message : String(error),
      );
    });
};

/** 经桌宠事件通道发送通知（按需加载，避免主流程静态依赖桌宠模块） */
const emitToPet: EmitDownloadNotice = (payload) => {
  emitOperationToApp(payload);
  void import('../../petDesktop/petIdeEventBridge')
    .then((module) => {
      module.pushDownloadNotice(payload);
    })
    .catch((error: unknown) => {
      aria2Logger.warn(
        '[Aria2-Notice] 桌宠通知发送失败:',
        error instanceof Error ? error.message : String(error),
      );
    });
};

/** 启动全局下载通知服务 */
export function initDownloadNoticeService(
  options: DownloadNoticeInitOptions,
): void {
  activeService?.stop();
  activeService = new DownloadNoticeService({
    ...options,
    emit: options.emit ?? emitToPet,
  });
  activeService.start();
}

/** 停止全局下载通知服务 */
export function stopDownloadNoticeService(): void {
  activeService?.stop();
  activeService = null;
}

/** 上报下载操作结果 */
export function notifyDownloadOperation(input: DownloadOperationNotice): void {
  if (activeService) {
    activeService.notifyOperation(input);
    return;
  }
  emitToPet(buildOperationPayload(input));
}
