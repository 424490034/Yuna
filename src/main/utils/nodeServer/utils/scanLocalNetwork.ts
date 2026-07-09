export interface ScannerOptions {
  port?: number;
  batchSize?: number;
}

interface ResponseData {
  name: string;
}

export type ScanLocalNetworkStatusReturn = {
  isScanning: boolean;
  scannedCount: number;
  activeIPs: string[];
  activeNames: Record<string, string>;
};

export class ScanLocalNetworkClass {
  private baseIP: string;
  private port: number;
  private batchSize: number;

  private allIPs: string[];
  private activeIPs: string[];
  private activeNames: Record<string, string>;
  private scannedIPs: Set<string>;
  private isStopped: boolean;
  private currentController: AbortController | null;

  constructor() {
    // 初始化默认值
    this.baseIP = '';
    this.port = 14520;
    this.batchSize = 20;

    // 初始化空状态
    this.allIPs = [];
    this.activeIPs = [];
    this.activeNames = {};
    this.scannedIPs = new Set();
    this.isStopped = true; // 初始状态为停止
    this.currentController = null;
  }

  public start(baseIP: string, options: ScannerOptions = {}): void {
    // 停止当前扫描（如果正在运行）
    this.stopScan();

    // 更新配置参数
    this.baseIP = baseIP;
    this.port = options.port || 14520;
    this.batchSize = options.batchSize || 20;

    // 初始化扫描状态
    this.allIPs = this.generateIPRange();
    this.activeIPs = [];
    this.activeNames = {};
    this.scannedIPs = new Set();
    this.isStopped = false;
    this.currentController = null;

    // 启动扫描循环
    this.startBackgroundScan();
  }

  private generateIPRange(): string[] {
    const segments = this.baseIP.split('.').slice(0, 3).join('.');
    return Array.from({ length: 254 }, (_, i) => `${segments}.${i + 1}`);
  }

  private async startBackgroundScan(): Promise<void> {
    while (!this.isStopped && this.allIPs.length > 0) {
      if (this.currentController) {
        this.currentController.abort();
      }

      this.currentController = new AbortController();
      (
        this.currentController.signal as unknown as {
          setMaxListeners: (data: number) => void;
        }
      )?.setMaxListeners?.(this.batchSize + 2);

      const batch = this.allIPs.splice(0, this.batchSize);
      await this.processBatch(batch);
    }
  }

  private async processBatch(ips: string[]): Promise<void> {
    const promises = ips.map((ip) =>
      this.checkIP(ip).finally(() => this.scannedIPs.add(ip)),
    );
    await Promise.allSettled(promises);
    this.currentController = null;
  }

  private async checkIP(ip: string): Promise<void> {
    try {
      const response = await fetch(
        `http://${ip}:${this.port}/api/listen/to/responder`,
        {
          method: 'POST',
          signal: this.currentController?.signal,
          headers: { 'Content-Type': 'application/json' },
          referrerPolicy: 'no-referrer',
        },
      );

      if (response.ok) {
        this.activeIPs.push(ip);
        const data = (await response.json()) as ResponseData;
        this.activeNames[ip] = data.name;
      }
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'AbortError') {
        // 非中止错误处理（可选）
      }
    }
  }

  public getStatus(): ScanLocalNetworkStatusReturn {
    return {
      isScanning: !this.isStopped && this.allIPs.length > 0,
      scannedCount: this.scannedIPs.size,
      activeIPs: [...this.activeIPs],
      activeNames: this.activeNames,
    };
  }

  public stopScan(): void {
    this.isStopped = true;
    this.currentController?.abort();
  }
}

export const ScanLocalNetwork = new ScanLocalNetworkClass();
