// info edgeViewEmulator：仿真机制（对齐 VS Code browserViewEmulator 职责，零旧代码）
// info 定位：渲染端是屏幕尺寸与缩放的权威方；本类从设备画像推导仿真视口并下发给
// info webContents.enableDeviceEmulation，同时拦截 CDP 的 Emulation/Input 命令——
// info 把直接改写视口的命令折叠进单一设备画像，坐标类 Input 命令按仿真缩放系数就地放大。

import {
  EdgeViewDebugger,
} from './edgeViewDebugger';

// info 设备画像（对齐 IBrowserDeviceProfile；字段缺失视为回退到容器尺寸/缩放）
export interface EdgeDeviceProfile {
  readonly width?: number;
  readonly height?: number;
  readonly mobile?: boolean;
  readonly deviceScaleFactor?: number;
  readonly userAgent?: string;
}

// info 仿真模块对 webContents 的最小依赖面（真实与测试可同构注入）
export interface EdgeEmulatorWebContentsLike {
  isDestroyed(): boolean;
  getURL(): string;
  getUserAgent(): string;
  setUserAgent(ua: string): void;
  disableDeviceEmulation(): void;
  enableDeviceEmulation(params: Record<string, unknown>): void;
  on(event: 'did-navigate', listener: () => void): void;
}

// info 视图仿真器：持有设备画像与最近布局，注册命令拦截器并对外暴露切换设备画像
export class EdgeViewEmulator {
  private device: EdgeDeviceProfile | undefined;
  private readonly defaultUserAgent: string;
  private lastLayout = { containerWidth: 1024, containerHeight: 768, scale: 1, hostZoom: 1 };
  private lastApplied: { viewportWidth: number; viewportHeight: number; scale: number; hostZoom: number; mobile: boolean } | undefined;

  constructor(
    private readonly debuggerOwner: EdgeViewDebugger,
    private readonly webContents: EdgeEmulatorWebContentsLike,
    private readonly log?: (msg: string) => void,
  ) {
    this.defaultUserAgent = webContents.getUserAgent();
    // info Chromium 可能在跨进程导航时重置仿真，导航后需要重放
    webContents.on('did-navigate', () => {
      this.lastApplied = undefined;
      void this.reapply();
    });
    this.disposeInterceptor = debuggerOwner.registerCommandInterceptor((method, params, sessionId) =>
      this.intercept(method, params, sessionId),
    );
  }

  private disposeInterceptor!: () => void;

  // info 当前设备画像
  get currentDevice(): EdgeDeviceProfile | undefined {
    return this.device;
  }

  // info 当前仿真缩放系数（布局缩放 × 宿主缩放）
  get emulatedScaleFactor(): number {
    return Math.max(0.01, this.lastLayout.scale * this.lastLayout.hostZoom);
  }

  // info 切换设备画像：同步 UA、必要时重放/取消仿真
  async setDevice(device: EdgeDeviceProfile | undefined): Promise<void> {
    const prev = this.device;
    this.device = device;

    const nextUA = device?.userAgent;
    if (prev?.userAgent !== nextUA) {
      try {
        this.webContents.setUserAgent(nextUA ?? this.defaultUserAgent);
      } catch {
        /* webContents 可能在切换间销毁 */
      }
    }

    if (prev && !device && this.isSafeToApplyEmulation()) {
      this.webContents.disableDeviceEmulation();
    }

    this.lastApplied = undefined;
    if (device && this.isSafeToApplyEmulation()) {
      this.reapply();
    }
  }

  // info 更新缓存布局（容器尺寸 + 缩放 + 宿主缩放）并重放仿真
  applyScreenEmulation(containerWidth: number, containerHeight: number, scale: number, hostZoom: number): void {
    this.lastLayout = { containerWidth, containerHeight, scale, hostZoom };
    this.reapply();
  }

  // info 重放仿真：由画像与布局推导视口尺寸/缩放，仅在变化时下发
  private reapply(): void {
    if (!this.device || !this.isSafeToApplyEmulation()) {
      return;
    }
    const { containerWidth, containerHeight, scale, hostZoom } = this.lastLayout;
    const s = Math.max(0.01, scale);
    const z = Math.max(0.01, hostZoom);
    const w = Math.max(1, Math.round(this.device.width ?? containerWidth / s));
    const h = Math.max(1, Math.round(this.device.height ?? containerHeight / s));
    const mobile = !!this.device.mobile;
    const last = this.lastApplied;
    if (
      last &&
      last.viewportWidth === w &&
      last.viewportHeight === h &&
      Math.abs(last.scale - s) < 0.0001 &&
      Math.abs(last.hostZoom - z) < 0.0001 &&
      last.mobile === mobile
    ) {
      return;
    }
    this.lastApplied = { viewportWidth: w, viewportHeight: h, scale: s, hostZoom: z, mobile };
    const params: Record<string, unknown> = {
      screenPosition: mobile ? 'mobile' : 'desktop',
      screenSize: { width: w, height: h },
      viewSize: { width: w, height: h },
      deviceScaleFactor: this.device.deviceScaleFactor ?? 0,
      viewPosition: { x: 0, y: 0 },
      scale: s * z,
    };

    // info 首次启用 mobile 时缩放不生效的已知缺陷：先用 desktop 启用再切 mobile
    if (mobile && !last) {
      try {
        this.webContents.enableDeviceEmulation({ ...params, screenPosition: 'desktop' });
      } catch {
        return;
      }
    }

    try {
      this.webContents.enableDeviceEmulation(params);
    } catch {
      /* 导航竞态下忽略 */
    }
  }

  private isSafeToApplyEmulation(): boolean {
    return !this.webContents.isDestroyed() && !!this.webContents.getURL();
  }

  // info 拦截 CDP Emulation/Input 命令（对齐 VS Code _intercept 语义）
  private intercept(method: string, params: unknown, sessionId?: string): Promise<unknown> | undefined {
    void sessionId;
    switch (method) {
      case 'Emulation.setDeviceMetricsOverride': {
        const p = (params ?? {}) as {
          width?: number;
          height?: number;
          mobile?: boolean;
          deviceScaleFactor?: number;
        };
        const next: EdgeDeviceProfile = {
          ...this.device,
          // info CDP 用 0 表示关闭对应 override
          width: p.width || undefined,
          height: p.height || undefined,
          mobile: p.mobile ?? this.device?.mobile,
          deviceScaleFactor: p.deviceScaleFactor ?? this.device?.deviceScaleFactor,
        };
        return this.setDevice(next).then(() => ({}));
      }
      case 'Emulation.clearDeviceMetricsOverride': {
        if (!this.device) {
          return Promise.resolve({});
        }
        // info 仅 userAgent 是画像中可独立保留的字段，其余按视口 metric 一并清除
        const rest: EdgeDeviceProfile = { userAgent: this.device.userAgent };
        const hasRest = rest.userAgent !== undefined;
        return this.setDevice(hasRest ? rest : undefined).then(() => ({}));
      }
      case 'Emulation.setUserAgentOverride': {
        const p = (params ?? {}) as {
          userAgent?: string;
          acceptLanguage?: string;
          platform?: string;
          userAgentMetadata?: unknown;
        };
        // info 仅折叠裸字符串 UA；携带客户端提示参数时无法往返，放行原始 CDP
        if (p.acceptLanguage !== undefined || p.platform !== undefined || p.userAgentMetadata !== undefined) {
          return undefined;
        }
        const ua = p.userAgent || undefined;
        return this.setDevice({ ...this.device, userAgent: ua }).then(() => ({}));
      }
      case 'Input.dispatchMouseEvent':
      case 'Input.dispatchDragEvent':
      case 'Input.synthesizeScrollGesture':
      case 'Input.synthesizePinchGesture':
      case 'Input.synthesizeTapGesture':
      case 'Input.dispatchTouchEvent':
        this.scaleInputCoordinates(params);
        return undefined; // info 让事件带修改后的参数透传
      default:
        return undefined;
    }
  }

  // info 就地放大 Input 坐标类字段，使屏幕坐标映射到仿真视口
  private scaleInputCoordinates(params: unknown): void {
    const scale = this.emulatedScaleFactor;
    if (scale === 1) {
      return;
    }
    const p = (params ?? {}) as {
      x?: number;
      y?: number;
      deltaX?: number;
      deltaY?: number;
      xDistance?: number;
      yDistance?: number;
      touchPoints?: { x: number; y: number }[];
    };
    if (p.x !== undefined && p.x !== 0) {
      p.x *= scale;
    }
    if (p.y !== undefined && p.y !== 0) {
      p.y *= scale;
    }
    if (p.deltaX !== undefined && p.deltaX !== 0) {
      p.deltaX *= scale;
    }
    if (p.deltaY !== undefined && p.deltaY !== 0) {
      p.deltaY *= scale;
    }
    if (p.xDistance !== undefined && p.xDistance !== 0) {
      p.xDistance *= scale;
    }
    if (p.yDistance !== undefined && p.yDistance !== 0) {
      p.yDistance *= scale;
    }
    if (Array.isArray(p.touchPoints)) {
      p.touchPoints = p.touchPoints.map((t) => ({
        ...t,
        x: t.x * scale,
        y: t.y * scale,
      }));
    }
  }

  // info 解除拦截器与事件（销毁清理）
  dispose(): void {
    if (this.disposeInterceptor) {
      this.disposeInterceptor();
    }
  }
}

// info 便捷入口：为指定 debugger 注册仿真拦截器，返回移除函数
// info @param debuggerOwner debugger 实例（registerCommandInterceptor 可用）
// info @param deps 依赖（webContents + 可选日志）
// info @returns 创建一个配备拦截器的 EdgeViewEmulator 并返回其句柄
export function registerEmulatorInterceptors(
  debuggerOwner: EdgeViewDebugger,
  deps: {
    webContents: EdgeEmulatorWebContentsLike;
    log?: (msg: string) => void;
  },
): EdgeViewEmulator {
  return new EdgeViewEmulator(debuggerOwner, deps.webContents, deps.log);
}