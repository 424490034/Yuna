// info 记忆 bank 操作契约：worker 与主线程回退共用同一份类型定义

// info bank 记录形状（与 mnemopi JSON 存储一致）
export interface MemoryBankRecord {
  // info 记录 id
  id: string;
  // info 正文
  content: string;
  // info 来源
  source?: string;
  // info 写入时工作目录
  cwd?: string;
  // info 时间戳
  ts: number;
}

// info 检索命中条目
export interface MemoryBankSearchItem {
  // info 记录 id
  id: string;
  // info 正文
  content: string;
  // info 来源
  source?: string;
  // info 时间戳
  timestamp: string;
}

// info worker 操作（按 kind 区分）
export type MemoryBankOp =
  | { kind: 'read'; file: string }
  | { kind: 'search'; files: string[]; query: string; limit: number }
  | { kind: 'count'; file: string }
  | { kind: 'save'; file: string; record: MemoryBankRecord }
  | { kind: 'listBanks'; dir: string }
  | { kind: 'bankOnlyCwd'; file: string; cwd: string }
  | { kind: 'listIds'; file: string }
  | { kind: 'findById'; file: string; id: string };

// info 操作到结果的映射
export interface MemoryBankOpResult {
  read: MemoryBankRecord[];
  search: MemoryBankSearchItem[];
  count: number;
  save: boolean;
  listBanks: string[];
  bankOnlyCwd: boolean;
  listIds: string[];
  findById: MemoryBankRecord | null;
}
