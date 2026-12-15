/**
 * Windows 合成器适配器探测：从 Chromium 合成器导出一个纹理，读取其所属 DXGI 适配器，
 * 随后立即释放纹理并销毁探测窗口。
 */
import { app, BrowserWindow } from 'electron';

/** 持有打开状态的合成器纹理与其隐藏窗口 */
export interface SharedTextureProbeTexture {
  /** 主进程本地 NT 句柄 */
  readonly ntHandle: Buffer;
  /** 释放纹理并销毁窗口（幂等） */
  release(): void;
}

/**
 * 在统一截止时间内等待图形初始化并导出一次合成器纹理。
 * @param timeoutMs - 总期限（毫秒）
 * @param signal - 中止信号
 * @returns 持有的纹理；非 Direct3D 11 合成或失败时返回 null
 */
export async function probeSharedTexture(
  timeoutMs: number,
  signal: AbortSignal,
): Promise<SharedTextureProbeTexture | null> {
  if (process.platform !== 'win32' || signal.aborted) {
    return null;
  }
  // 本次探测生命周期控制器
  const lifetime = new AbortController();
  /** 中止探测 */
  const abort = (): void => {
    lifetime.abort();
  };
  // 超时定时器
  const timer = setTimeout(abort, timeoutMs);
  signal.addEventListener('abort', abort, { once: true });
  try {
    if (!(await graphicsReady(lifetime.signal))) {
      return null;
    }
    for (let attempt = 0; attempt < 2 && !lifetime.signal.aborted; attempt++) {
      // 单次导出结果（每次占一半时间预算）
      const texture = await exportTexture(timeoutMs / 2, lifetime.signal);
      if (texture !== null) {
        return texture;
      }
    }
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

/** 等待 GPU 信息收集完整并判断合成走 Direct3D 11 */
function graphicsReady(signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    /** 结束判断 */
    const finish = (available: boolean): void => {
      signal.removeEventListener('abort', abort);
      resolve(available);
    };
    /** 中止判断 */
    const abort = (): void => {
      finish(false);
    };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) {
      finish(false);
      return;
    }
    void (async () => {
      try {
        // 完整 GPU 信息
        const info = await app.getGPUInfo('complete');
        if (signal.aborted) {
          return;
        }
        const d3d11 = typeof info === 'object' && info !== null && 'auxAttributes' in info
          && typeof info.auxAttributes === 'object' && info.auxAttributes !== null
          && 'displayType' in info.auxAttributes && info.auxAttributes.displayType === 'ANGLE_D3D11';
        finish(d3d11 && app.getGPUFeatureStatus().gpu_compositing.startsWith('enabled'));
      } catch {
        // GPU 进程失败时无法导出 Direct3D 纹理
        finish(false);
      }
    })();
  });
}

/** 绘制一个离屏窗口并导出首个共享纹理，保留窗口直至释放 */
function exportTexture(timeoutMs: number, signal: AbortSignal): Promise<SharedTextureProbeTexture | null> {
  return new Promise((resolve) => {
    // 离屏窗口
    let window: BrowserWindow | undefined;
    // 是否已结束
    let settled = false;
    /** 销毁探测窗口 */
    const destroy = (): void => {
      if (window !== undefined && !window.isDestroyed()) {
        window.destroy();
      }
    };
    /** 结束导出 */
    const finish = (texture: SharedTextureProbeTexture | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (texture === null) {
        destroy();
      }
      resolve(texture);
    };
    /** 导出超时触发 */
    const timer = setTimeout(() => {
      finish(null);
    }, timeoutMs);
    /** 中止导出 */
    const abort = (): void => {
      finish(null);
    };
    signal.addEventListener('abort', abort, { once: true });
    try {
      window = new BrowserWindow({
        show: false,
        width: 16,
        height: 16,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          offscreen: { useSharedTexture: true },
        },
      });
      window.on('closed', () => {
        finish(null);
      });
      window.webContents.on('render-process-gone', () => {
        finish(null);
      });
      window.webContents.on('paint', (event) => {
        // 渲染产生的共享纹理
        const texture = event.texture;
        if (texture === undefined) {
          return;
        }
        // NT 句柄
        const ntHandle = texture.textureInfo.handle.ntHandle;
        if (ntHandle === undefined || settled) {
          texture.release();
          return;
        }
        // 是否已释放
        let released = false;
        finish({
          ntHandle,
          release: () => {
            if (released) {
              return;
            }
            released = true;
            texture.release();
            destroy();
          },
        });
      });
      void window.loadURL(
        'data:text/html,<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"></head><body>x</body></html>',
      ).catch(() => {
        finish(null);
      });
    } catch {
      // 探测窗口创建前硬件加速可能不可用
      finish(null);
    }
  });
}
