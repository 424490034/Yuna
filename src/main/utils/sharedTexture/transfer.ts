/**
 * 单帧纹理从主进程向渲染层的传输：通过 Electron sharedTexture.subtle 将主进程导入转移到页面，
 * 并跟踪渲染层导入结果与释放/失效结算。主进程自己的引用由导入缓存持有，生命周期长于传输。
 */
import type { WebFrameMain } from 'electron';
import { IpcMainKey } from '../../consts';
import type {
  SentSharedTexture,
  SentSharedTextureSettlement,
  SharedTextureRendererImport,
  SharedTextureTransferMessage,
} from './types';

/**
 * 将纹理导入转移并发送给指定渲染帧。
 * @param frame - 已授权的渲染帧
 * @param id - 展示编号（渲染层回传时携带）
 * @param imported - 主进程纹理导入
 * @param metadata - Host 元数据文本（原样转发）
 * @param settle - 结算回调（仅触发一次）
 * @returns 已发送纹理句柄
 */
export function sendSharedTexture(
  frame: WebFrameMain,
  id: number,
  imported: Pick<Electron.SharedTextureImportedSubtle, 'startTransferSharedTexture'>,
  metadata: string,
  settle: (settlement: SentSharedTextureSettlement) => void,
): SentSharedTexture {
  // 导入完成 Promise 控制器
  const delivery = Promise.withResolvers<void>();
  // 是否已收到渲染层导入回复
  let answered = false;
  // 是否已结算
  let settled = false;
  /** 执行一次性结算 */
  const finish = (settlement: SentSharedTextureSettlement): void => {
    if (settled) {
      return;
    }
    settled = true;
    settle(settlement);
  };
  // 返回的已发送句柄
  const sent: SentSharedTexture = {
    delivered: delivery.promise,
    imported(result: SharedTextureRendererImport) {
      if (answered) {
        return;
      }
      answered = true;
      if ('syncToken' in result) {
        delivery.resolve();
        return;
      }
      delivery.reject(new Error(
        result.invalidated
          ? result.error
          : `渲染层无法导入共享纹理: ${result.error}`,
      ));
      finish(result.invalidated ? 'invalidated' : 'released');
    },
    released() {
      // 渲染层只会释放已持有的引用，早于导入回复的释放视为导入成功
      if (!answered) {
        answered = true;
        delivery.resolve();
      }
      finish('released');
    },
    abandon() {
      // 渲染层文档或进程已消失，引用不会被观测到，以 invalidated 结算
      finish('invalidated');
      if (answered) {
        return;
      }
      answered = true;
      delivery.reject(new Error('渲染文档在导入共享纹理前已关闭'));
    },
  };
  try {
    // 构造传输消息
    const message: SharedTextureTransferMessage = {
      id,
      transfer: imported.startTransferSharedTexture(),
      metadata,
    };
    frame.send(IpcMainKey.SharedTexture, message);
  } catch (error) {
    answered = true;
    delivery.reject(error);
    finish('released');
  }
  return sent;
}
