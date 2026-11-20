/**
 * 原生 read Office 接线测试 — DOCX 经媒体链抽取为文本，不落入 worker。
 */
import { describe, expect, it } from '@jest/globals';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Document, Packer, Paragraph } from 'docx';
import { z } from 'zod';

import { buildIdeNativeToolEntries } from './ideNativeTools';
import { IdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';

/** 固定返回的 worker 桩，用于证明 Office 读取未下发到 worker */
class StubNativeWorkerClient extends IdeToolWorkerClient {
  /** 构造桩客户端 */
  constructor(private readonly result: unknown) {
    super();
  }

  /** 固定调用结果 */
  override async call(): Promise<unknown> {
    return this.result;
  }

  /** 固定 read schema */
  override async describe(): Promise<{ description: string; parameters: unknown }> {
    return {
      description: 'read workspace file',
      parameters: z.object({ path: z.string() }),
    };
  }
}

describe('native read Office 接线', () => {
  it('DOCX 经 read 返回抽取文本且不调用 worker', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-docx-'));
    const document = new Document({
      sections: [{ children: [new Paragraph('DOCX wired body')] }],
    });
    await fs.writeFile(path.join(root, 'report.docx'), await Packer.toBuffer(document));
    const entries = await buildIdeNativeToolEntries({
      workspaceRoot: root,
      threadId: 'native-read-docx-test',
      client: new StubNativeWorkerClient({
        content: [{ type: 'text', text: 'worker-should-not-run' }],
      }),
      waitApproval: async () => true,
      emitApproval: () => undefined,
    });
    const readTool = entries.read;
    expect(readTool).toBeDefined();
    const result = await readTool.execute({ path: 'report.docx' });
    expect(typeof result).toBe('string');
    const text = String(result);
    expect(text).toContain('Office document: report.docx (docx)');
    expect(text).toContain('DOCX wired body');
    expect(text).not.toContain('worker-should-not-run');
    await fs.rm(root, { recursive: true, force: true });
  }, 60_000);
});
