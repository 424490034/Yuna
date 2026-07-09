import type { Server } from 'socket.io';
import { getSocketIo } from '../../../io';
import type {
  EdgeFaviconBatchDoneEvent,
  EdgeFaviconBatchProgressEvent,
  EdgeFaviconFetchFailedEvent,
  EdgeFaviconUpdatedEvent,
} from '../../../types/edge/faviconCache';
import { FaviconEventName, type FaviconEventNameType } from './faviconConstants';

// info Favicon 事件发射器(基于 Socket.IO 全局单例)
class FaviconEventEmitterClass {
  // info 获取当前 Socket.IO 实例(可能为 null)
  private getIo(): Server | null {
    return getSocketIo();
  }

  // info 推送单个 favicon 更新事件
  emitUpdated(payload: EdgeFaviconUpdatedEvent): void {
    this.emit(FaviconEventName.Updated, payload);
  }

  // info 推送批量任务进度事件
  emitBatchProgress(payload: EdgeFaviconBatchProgressEvent): void {
    this.emit(FaviconEventName.BatchProgress, payload);
  }

  // info 推送批量任务完成事件
  emitBatchDone(payload: EdgeFaviconBatchDoneEvent): void {
    this.emit(FaviconEventName.BatchDone, payload);
  }

  // info 推送单个抓取失败事件
  emitFetchFailed(payload: EdgeFaviconFetchFailedEvent): void {
    this.emit(FaviconEventName.FetchFailed, payload);
  }

  // info 通用事件发射方法
  private emit(eventName: FaviconEventNameType, payload: unknown): void {
    try {
      const io = this.getIo();

      if (!io) {
        // info Socket.IO 未初始化(可能是测试环境),静默忽略
        return;
      }

      io.emit(eventName, payload);
    } catch {
      // info 推送失败不影响主流程
    }
  }
}

// info 全局单例
export const FaviconEventEmitter = new FaviconEventEmitterClass();
