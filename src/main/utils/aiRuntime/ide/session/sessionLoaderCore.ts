// info history:// 磁盘回退读取：流式分帧 + 坏行容忍 + header（title slot）剥离（P3.1）
import * as fs from 'node:fs';

import { deriveCurrentView } from './sessionContextCore';
import type { SessionEntry } from './sessionEntriesCore';
import { createSessionEntryLoader } from './sessionMigrationCore';
import { parseHeaderLineSafe } from './sessionJsonlCore';
import { warnDamagedSessionHeader } from './sessionPersistenceWarnCore';
import type { SessionStoreMessage } from './sessionStoreCore';

// info 流式读取会话文件 entries（fs.createReadStream 增量分帧；首行 header 消费版本号；坏行容忍）
export async function visitEntriesFromFileStream(
  file: string,
  visit: (entry: SessionEntry) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(file, { encoding: 'utf-8' });
    let buffer = '';
    let lineIndex = 0;
    // info 单条装载管线（缺省按旧版迁移口径；首行 header 解析后按实际版本重建）
    let loadEntry = createSessionEntryLoader({ headerVersion: 0 });
    // info 处理整行（首行 header 消费版本号；坏行静默容忍；载荷校验失败丢弃并告警）
    const handleLine = (line: string): void => {
      const current = lineIndex;
      lineIndex += 1;
      if (!line.trim()) {
        return;
      }
      if (current === 0) {
        // info 首行 header：安全解析并消费 schema 版本（损坏时按旧版 0 降级）
        const header = parseHeaderLineSafe(line);
        if (header.damaged) {
          warnDamagedSessionHeader({ file, reason: 'invalid-header' });
        }
        loadEntry = createSessionEntryLoader({ headerVersion: header.version });
        return;
      }
      try {
        const parsed: unknown = JSON.parse(line);
        const entry = loadEntry(parsed);
        if (entry) {
          visit(entry);
        }
      } catch {
        // info 坏行跳过不中断
      }
    };
    stream.on('data', (chunk: string | Buffer) => {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        handleLine(line);
        newlineIndex = buffer.indexOf('\n');
      }
    });
    stream.on('end', () => {
      // info 尾行无换行也处理（torn 行由 handleLine 容错）
      if (buffer.length > 0) {
        handleLine(buffer);
        buffer = '';
      }
      resolve();
    });
    stream.on('error', (err) => reject(err));
  });
}

// info 只读加载会话消息（派生当前视图；文件缺失/损坏返回空数组）
export async function loadSessionMessagesReadOnly(file: string): Promise<SessionStoreMessage[]> {
  const entries: SessionEntry[] = [];
  try {
    await visitEntriesFromFileStream(file, (entry) => entries.push(entry));
  } catch {
    // info 文件不可读：视为空会话
    return [];
  }
  return deriveCurrentView(entries).messages;
}
