/**
 * memoryDecisionConsolidationService 单测：三文件落盘、非法输出回退、行预算裁剪。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runDecisionConsolidation } from '../memoryDecisionConsolidationService';

describe('runDecisionConsolidation', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'decision-consolidate-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('解析模型 JSON 并写入三文件', async () => {
    await fs.writeFile(path.join(dir, 'decisions.md'), '- 决定A\n', 'utf-8');
    const generate = jest.fn(async () =>
      JSON.stringify({
        architecture: '## 结构\n- 使用 X',
        product: '## 产品\n- 行为 Y',
        style: '## 风格\n- 语气 Z',
      }),
    );
    const result = await runDecisionConsolidation({ memoryDir: dir, projectDocs: '', generate });
    expect(result.ok).toBe(true);
    expect(result.writtenFiles).toEqual(['architecture.md', 'product.md', 'style.md']);
    expect(await fs.readFile(path.join(dir, 'architecture.md'), 'utf-8')).toContain('使用 X');
    expect(await fs.readFile(path.join(dir, 'style.md'), 'utf-8')).toContain('语气 Z');
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('模型输出非法 JSON 时 ok=false 且不写文件', async () => {
    const generate = jest.fn(async () => 'not json');
    const result = await runDecisionConsolidation({ memoryDir: dir, projectDocs: '', generate });
    expect(result.ok).toBe(false);
    await expect(fs.access(path.join(dir, 'architecture.md'))).rejects.toBeTruthy();
  });

  it('行预算裁剪生效', async () => {
    const many = Array.from({ length: 5 }, (_, index) => `- 行${index}`).join('\n');
    const generate = jest.fn(async () =>
      JSON.stringify({ architecture: many, product: '', style: '' }),
    );
    const result = await runDecisionConsolidation({
      memoryDir: dir,
      projectDocs: '',
      generate,
      maxFileLines: 2,
    });
    expect(result.ok).toBe(true);
    expect(result.lineCounts.architecture).toBe(2);
    const content = await fs.readFile(path.join(dir, 'architecture.md'), 'utf-8');
    expect(content.split('\n').length).toBe(2);
  });
});
