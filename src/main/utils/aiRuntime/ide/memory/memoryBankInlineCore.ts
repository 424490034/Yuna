// info 记忆 bank 主线程回退实现：与 worker 内逻辑等价，worker 不可用时兜底
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { MemoryBankOp, MemoryBankOpResult, MemoryBankRecord } from './memoryBankTypes';

// info 读取记录（缺失/损坏返回空）
function readRecords(file: string): MemoryBankRecord[] {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as MemoryBankRecord[]) : [];
  } catch {
    return [];
  }
}

// info 写回记录
function writeRecords(file: string, records: MemoryBankRecord[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(records), 'utf-8');
}

// info 时间戳转 ISO（非法值按 0）
function isoTime(ts: number): string {
  return new Date(Number.isFinite(ts) ? ts : 0).toISOString();
}

// info 主线程回退执行一次操作（返回类型与 worker 一致）
export function applyMemoryBankOpInline<K extends MemoryBankOp['kind']>(
  op: Extract<MemoryBankOp, { kind: K }>,
): MemoryBankOpResult[K] {
  const input = op as MemoryBankOp;
  switch (input.kind) {
    case 'read':
      return readRecords(input.file) as unknown as MemoryBankOpResult[K];
    case 'search': {
      const lower = input.query.toLowerCase();
      const matched = input.files.flatMap((file) =>
        readRecords(file).filter((row) => row.content.toLowerCase().includes(lower)),
      );
      matched.sort((left, right) => left.ts - right.ts);
      return matched.slice(-input.limit).map((row) => ({
        id: row.id,
        content: row.content,
        ...(row.source ? { source: row.source } : {}),
        timestamp: isoTime(row.ts),
      })) as unknown as MemoryBankOpResult[K];
    }
    case 'count':
      return readRecords(input.file).length as unknown as MemoryBankOpResult[K];
    case 'save': {
      const records = readRecords(input.file);
      if (!records.some((row) => row.id === input.record.id)) {
        records.push(input.record);
      }
      writeRecords(input.file, records);
      return true as unknown as MemoryBankOpResult[K];
    }
    case 'listBanks':
      try {
        return fs
          .readdirSync(input.dir, { withFileTypes: true })
          .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
          .map((entry) => entry.name.replace(/\.json$/, '')) as unknown as MemoryBankOpResult[K];
      } catch {
        return [] as unknown as MemoryBankOpResult[K];
      }
    case 'bankOnlyCwd': {
      const records = readRecords(input.file);
      return (records.length > 0 &&
        records.every((row) => typeof row.cwd === 'string' && row.cwd === input.cwd)) as unknown as MemoryBankOpResult[K];
    }
    case 'listIds':
      return readRecords(input.file).map((row) => row.id) as unknown as MemoryBankOpResult[K];
    case 'findById':
      return (readRecords(input.file).find((row) => row.id === input.id) ?? null) as unknown as MemoryBankOpResult[K];
    default:
      throw new Error('unknown memory bank op');
  }
}
