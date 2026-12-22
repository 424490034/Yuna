/**
 * 写作训练记录：把成功的写作请求（系统 / 用户提示词与模型输出）按行存成 JSONL，可导出与清空。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 一条记录
export interface WritingRecordLine {
  at: number;
  projectId: string;
  sceneId: string;
  kind: string;
  modelId: string;
  system: string;
  user: string;
  text: string;
  ms: number;
}

// 记录概况
export interface WritingRecordsInfo {
  count: number;
  bytes: number;
  lastAt: number | null;
  file: string;
}

// 条数上限（超出丢最旧）
const MAX_RECORDS = 2000;
// 单条文本上限
const MAX_TEXT_CHARS = 200_000;

// 写作记录存储
export class WritingRecords {
  constructor(private readonly file: string, private readonly now: () => number = Date.now) {}

  // 读取全部记录
  async all(): Promise<WritingRecordLine[]> {
    const raw = await readJson<unknown>(this.file, []);
    return Array.isArray(raw) ? (raw as WritingRecordLine[]) : [];
  }

  // 追加一条（原子写，超上限丢最旧）
  async append(line: WritingRecordLine): Promise<void> {
    const clamped: WritingRecordLine = {
      ...line,
      system: line.system.slice(0, MAX_TEXT_CHARS),
      user: line.user.slice(0, MAX_TEXT_CHARS),
      text: line.text.slice(0, MAX_TEXT_CHARS),
    };
    const list = await this.all();
    list.push(clamped);
    while (list.length > MAX_RECORDS) list.shift();
    await writeJsonAtomic(this.file, list);
  }

  // 概况
  async info(): Promise<WritingRecordsInfo> {
    const list = await this.all();
    return {
      count: list.length,
      bytes: Buffer.byteLength(JSON.stringify(list), 'utf8'),
      lastAt: list.length ? list[list.length - 1].at : null,
      file: this.file,
    };
  }

  // 清空
  async clear(): Promise<void> {
    await writeJsonAtomic(this.file, []);
  }

  // 导出为 JSONL 文件，返回路径
  async exportTo(dir: string): Promise<{ file: string; count: number }> {
    const list = await this.all();
    await fs.mkdir(dir, { recursive: true });
    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, '-');
    const out = path.join(dir, `writing-records-${stamp}.jsonl`);
    await fs.writeFile(
      out,
      list.map((line) => JSON.stringify(line)).join('\n') + (list.length ? '\n' : ''),
      'utf8',
    );
    return { file: out, count: list.length };
  }
}
