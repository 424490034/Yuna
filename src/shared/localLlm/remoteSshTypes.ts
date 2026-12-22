/**
 * 租用实例 ssh 通道与实例目录的共享类型。
 */

// 一条 ssh 路线（direct 或经中转）
export interface SshRoute {
  // 路线名
  route: string;
  // 主机
  host: string;
  // 端口
  port: number;
}

// 运行器需要的实例信息
export interface RentalInfo {
  // 合约 / 实例 id
  rentalId: number;
  // 显示名
  label: string;
  // 是否在运行
  running: boolean;
  // 可尝试的 ssh 路线
  routes: SshRoute[];
}

// 实例目录接口（运行器查询与记录备注）
export interface RentalDirectory {
  info(rentalId: number): RentalInfo | null;
  note(rentalId: number, message: string): void;
}

// 跟随脚本发送的数据源：字符串或可读流（结构化，避免在共享层引入 node 类型）
export type StdinSource =
  | string
  | {
      pipe: (dest: { write: (chunk: Uint8Array) => unknown; end?: () => unknown }) => unknown;
      on: (event: string, cb: (arg: unknown) => void) => unknown;
    };

// 脚本运行选项
export interface RunOptions {
  // 跟随脚本之后的 stdin 数据
  stdin?: StdinSource;
  // 超时（0 = 不限），默认 60 秒
  timeoutMs?: number;
  // 逐行回调
  onLine?: (line: string) => void;
  // 取消信号
  signal?: AbortSignal;
}

// 脚本运行结果
export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

// 隧道进程
export interface TunnelProc {
  kill(): void;
  // 永不 reject
  readonly exited: Promise<{ code: number | null; stderr: string }>;
}
