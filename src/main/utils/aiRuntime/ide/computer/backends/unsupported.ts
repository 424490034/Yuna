// info 未接入平台后端：仅返回真实不可用能力，读取与输入一律明确拒绝
// info 拒绝携带平台与原因，绝不静默降级或伪造空结果

import { unsupportedCapabilities } from '../capabilities';
import { DesktopError } from '../errors';
import type {
  DesktopApplication,
  DesktopAxNode,
  DesktopAxSnapshot,
  DesktopCapture,
  DesktopCapabilities,
  DesktopDisplay,
  DesktopOpenRequest,
  DesktopOpenResult,
  DesktopPlatform,
  DesktopSkippedFeature,
  DesktopWindow,
} from '../types';
import type {
  AxQueryRequest,
  AxRefRequest,
  AxSnapshotRequest,
  DesktopBackend,
} from './types';

/** 未接入平台选项 */
export interface UnsupportedBackendOptions {
  platform: DesktopPlatform;
  reason: string;
  hint: string;
  skipped?: DesktopSkippedFeature[];
}

/** 未接入平台后端 */
export class UnsupportedDesktopBackend implements DesktopBackend {
  /** 后端种类 */
  readonly kind = 'unsupported' as const;

  /** 平台 */
  readonly platform: DesktopPlatform;

  /** 拒绝原因 */
  readonly #reason: string;

  /** 可操作提示 */
  readonly #hint: string;

  /** 明确跳过的能力项 */
  readonly #skipped: DesktopSkippedFeature[] | undefined;

  constructor(options: UnsupportedBackendOptions) {
    this.platform = options.platform;
    this.#reason = options.reason;
    this.#hint = options.hint;
    this.#skipped = options.skipped;
  }

  /** 返回真实不可用能力 */
  async capabilities(): Promise<DesktopCapabilities> {
    return unsupportedCapabilities(this.platform, new Date().toISOString(), {
      reason: this.#reason,
      hint: this.#hint,
      ...(this.#skipped ? { skipped: this.#skipped } : {}),
    });
  }

  /** 统一拒绝不可用能力 */
  #reject(): never {
    throw new DesktopError('UNSUPPORTED_PLATFORM', this.#reason, this.#hint);
  }

  async listDisplays(): Promise<DesktopDisplay[]> {
    return this.#reject();
  }

  async listWindows(): Promise<DesktopWindow[]> {
    return this.#reject();
  }

  async listApplications(): Promise<DesktopApplication[]> {
    return this.#reject();
  }

  async capture(): Promise<DesktopCapture> {
    return this.#reject();
  }

  async axSnapshot(request: AxSnapshotRequest): Promise<DesktopAxSnapshot> {
    void request;
    return this.#reject();
  }

  async axQuery(request: AxQueryRequest): Promise<DesktopAxSnapshot> {
    void request;
    return this.#reject();
  }

  async axNode(request: AxRefRequest): Promise<DesktopAxNode> {
    void request;
    return this.#reject();
  }

  async axChildren(request: AxRefRequest): Promise<DesktopAxNode[]> {
    void request;
    return this.#reject();
  }

  async axAttributes(request: AxRefRequest): Promise<Array<[string, string]>> {
    void request;
    return this.#reject();
  }

  async openApplication(request: DesktopOpenRequest): Promise<DesktopOpenResult> {
    void request;
    return this.#reject();
  }
}
