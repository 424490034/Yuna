/**
 * 渲染层 preload 侧的共享纹理桥：接收主进程纹理传输、完成 Electron 导入、
 * 向页面暴露 `dshDesktop.textures` 消费接口，并回传导入结果与释放事件。
 */
import { sharedTexture } from 'electron';
import { IpcMainKey } from '../../consts';
import type {
  SharedTextureClientExport,
  SharedTextureLease,
  SharedTextureRendererImport,
  SharedTextureTransferMessage,
} from './types';

/** 渲染层 preload 的 ipcRenderer 最小面 */
export interface SharedTextureRendererIpc {
  /** 监听主进程消息 */
  on(channel: string, listener: (event: unknown, value: unknown) => void): unknown;
  /** 发送消息给主进程 */
  send(channel: string, ...args: unknown[]): void;
}

/** 判断值是否为普通对象记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判断值是否为数字 */
function isNumber(value: unknown): value is number {
  return typeof value === 'number';
}

/** 解析并校验传输对象结构 */
function parseTransferData(value: unknown): Electron.SharedTextureTransfer | undefined {
  if (!isRecord(value) || !isRecord(value.codedSize) || !isRecord(value.visibleRect)) {
    return undefined;
  }
  // 传输字段解构
  const { transfer, syncToken, pixelFormat, timestamp } = value;
  // 编码尺寸解构
  const { width, height } = value.codedSize;
  // 可见区域解构
  const { x, y, width: visibleWidth, height: visibleHeight } = value.visibleRect;
  if (
    typeof transfer !== 'string'
    || typeof syncToken !== 'string'
    || typeof pixelFormat !== 'string'
    || !isNumber(timestamp)
    || !isNumber(width)
    || !isNumber(height)
    || !isNumber(x)
    || !isNumber(y)
    || !isNumber(visibleWidth)
    || !isNumber(visibleHeight)
  ) {
    return undefined;
  }
  return {
    transfer,
    syncToken,
    pixelFormat,
    timestamp,
    codedSize: { width, height },
    visibleRect: { x, y, width: visibleWidth, height: visibleHeight },
  };
}

/** 解析主进程传输消息，缺少编号则返回 undefined */
function parseTransfer(
  value: unknown,
): { id: number; message: SharedTextureTransferMessage | undefined } | undefined {
  if (!isRecord(value) || typeof value.id !== 'number') {
    return undefined;
  }
  // 校验后的传输对象
  const transfer = parseTransferData(value.transfer);
  // 元数据文本
  const { metadata } = value;
  return {
    id: value.id,
    message:
      transfer === undefined || typeof metadata !== 'string'
        ? undefined
        : { id: value.id, transfer, metadata },
  };
}

/** 解析元数据 JSON 文本（空串表示无元数据） */
function parseMetadata(text: string): { value: unknown } | undefined {
  if (text === '') {
    return { value: null };
  }
  try {
    return { value: JSON.parse(text) };
  } catch {
    return undefined;
  }
}

/**
 * 创建页面可见的共享纹理消费接口。
 * @param ipc - preload 的 ipcRenderer
 * @returns `dshDesktop.textures` 操作面
 */
export function createSharedTextureClientExport(ipc: SharedTextureRendererIpc): SharedTextureClientExport {
  /** 当前唯一纹理消费者 */
  let listener: ((lease: SharedTextureLease) => void) | undefined;
  /** 回传导入结果 */
  const report = (id: number, result: SharedTextureRendererImport): void => {
    ipc.send(IpcMainKey.SharedTextureImported, id, result);
  };
  ipc.on(IpcMainKey.SharedTexture, (_event, value: unknown) => {
    // 解析后的传输
    const parsed = parseTransfer(value);
    if (parsed === undefined) {
      console.error('共享纹理：忽略缺少编号的传输');
      return;
    }
    // 解构编号与消息
    const { id, message } = parsed;
    if (message === undefined) {
      report(id, { error: '无效的共享纹理传输' });
      return;
    }
    // 解析后的元数据
    const metadata = parseMetadata(message.metadata);
    if (metadata === undefined) {
      report(id, { error: '共享纹理元数据不是合法 JSON' });
      return;
    }
    // 当前消费者
    const consumer = listener;
    if (consumer === undefined) {
      report(id, { error: '共享纹理没有消费者' });
      return;
    }
    // 导入后的纹理
    let imported: Electron.SharedTextureImportedSubtle | undefined;
    try {
      imported = sharedTexture.subtle.finishTransferSharedTexture(message.transfer);
      report(id, imported.getFrameCreationSyncToken());
    } catch (error) {
      // 导入失败原因文本
      const text = error instanceof Error ? error.message : String(error);
      if (imported === undefined) {
        report(id, { error: text });
      } else {
        try {
          report(id, { error: text, invalidated: true });
        } finally {
          imported.release();
        }
      }
      return;
    }
    // 已持有的导入引用
    const texture = imported;
    // 视频帧
    let frame: VideoFrame | undefined;
    // 是否已释放
    let released = false;
    /** 释放租约并通知主进程 */
    const release = (): void => {
      if (released) {
        return;
      }
      released = true;
      frame?.close();
      texture.release(() => {
        ipc.send(IpcMainKey.SharedTextureReleased, id);
      });
    };
    try {
      frame = texture.getVideoFrame();
      consumer({ metadata: metadata.value, frame, release });
    } catch (error) {
      release();
      throw error;
    }
  });
  return {
    onFrame(next) {
      if (listener !== undefined) {
        throw new Error('共享纹理已有消费者');
      }
      listener = next;
      return () => {
        if (listener === next) {
          listener = undefined;
        }
      };
    },
  };
}
