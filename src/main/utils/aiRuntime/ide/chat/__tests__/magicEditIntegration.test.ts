// info magic edit 与 IDE edit 工具接线集成测试：模式切换、真实文件落盘、审批门拒绝
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { IdeToolCallInput } from '../../../../ai/tools/ide/clientTypes';
import type { IdeToolWorkerClient } from '../../../../ai/tools/ide/IdeToolWorkerClient';
import { buildIdeNativeToolEntries } from '../ideNativeTools';
import type { MagicCompleter } from '../magic/magicTypes';

jest.setTimeout(90000);

/** 示例源码 */
const SOURCE = [
  'function total(items: number[]) {',
  '\tlet sum = 0;',
  '\tfor (const item of items) {',
  '\t\tsum += item;',
  '\t}',
  '\treturn sum;',
  '}',
  '',
].join('\n');

/** 构造最小 worker 客户端（magic 分支不进入 worker 执行） */
function createMockClient(): IdeToolWorkerClient {
  return {
    call: jest.fn(async (_input: IdeToolCallInput) => ({ content: [] })),
    getEngineVersion: jest.fn(async () => '18.20.2'),
  } as unknown as IdeToolWorkerClient;
}

/** 构造带 magic 选项的构建参数 */
function buildOptions(workspaceRoot: string, complete: MagicCompleter, overrides: Record<string, unknown> = {}) {
  return {
    workspaceRoot,
    threadId: 'thread-magic',
    waitApproval: jest.fn(async () => true),
    emitApproval: jest.fn(),
    resolveGate: jest.fn(() => ({ action: 'pass' as const })),
    client: createMockClient(),
    magicEdit: { complete, modelName: 'test-model' },
    ...overrides,
  };
}

describe('IDE edit 工具 magic 模式', () => {
  it('切换到 magic 描述并按 `# path` 段落编辑真实文件', async () => {
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-magic-tool-'));
    const file = path.join(workspace, 'sample.ts');
    await fs.writeFile(file, SOURCE, 'utf8');
    const complete: MagicCompleter = async () => ({
      text: '["sub",6,"sum;","sum + 1;"]',
      truncated: false,
    });

    const entries = await buildIdeNativeToolEntries(buildOptions(workspace, complete));
    expect(String(entries.edit.description)).toContain('one `# path` section per file');

    const output = await entries.edit.execute({
      input: '# sample.ts\n- Make total return sum + 1.',
    });

    expect(await fs.readFile(file, 'utf8')).toBe(SOURCE.replace('return sum;', 'return sum + 1;'));
    const text = typeof output === 'string' ? output : '';
    expect(text).toContain('Updated sample.ts.');
  });

  it('逐文件规则拒绝时不写入该文件', async () => {
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-magic-tool-deny-'));
    const file = path.join(workspace, 'sample.ts');
    await fs.writeFile(file, SOURCE, 'utf8');
    const complete: MagicCompleter = async () => ({
      text: '["sub",6,"sum;","sum + 1;"]',
      truncated: false,
    });

    const entries = await buildIdeNativeToolEntries(
      buildOptions(workspace, complete, {
        interaction: { threadId: 'thread-magic' },
        resolveGate: jest.fn(() => ({ action: 'reject' as const, reason: '用户拒绝' })),
      }),
    );

    const output = await entries.edit.execute({
      input: '# sample.ts\n- Make total return sum + 1.',
    });

    expect(await fs.readFile(file, 'utf8')).toBe(SOURCE);
    expect(String(output)).toContain('用户未批准');
  });

  it('逐文件 ask 时每个文件各弹一次既有审批卡', async () => {
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-magic-tool-ask-'));
    const first = path.join(workspace, 'first.ts');
    const second = path.join(workspace, 'second.ts');
    await fs.writeFile(first, SOURCE, 'utf8');
    await fs.writeFile(second, 'export const limit = 1;\n', 'utf8');
    const complete: MagicCompleter = async (request) => ({
      text: request.includes('File `second.ts`') ? '["sub",1,"1","2"]' : '["sub",2,"= 0","= 1"]',
      truncated: false,
    });
    const waitApproval = jest.fn(async () => true);

    const entries = await buildIdeNativeToolEntries(
      buildOptions(workspace, complete, {
        interaction: { threadId: 'thread-magic' },
        waitApproval,
        resolveGate: jest.fn(() => ({ action: 'ask' as const })),
      }),
    );

    await entries.edit.execute({
      input: '# first.ts\n- Start at 1.\n# second.ts\n- Raise the limit to 2.',
    });

    expect(waitApproval).toHaveBeenCalledTimes(2);
    const paths = (waitApproval.mock.calls as unknown[][]).map(
      (call) => (call[0] as { path: string }).path,
    );
    expect(paths.sort()).toEqual(['first.ts', 'second.ts']);
    expect(await fs.readFile(first, 'utf8')).toBe(SOURCE.replace('let sum = 0;', 'let sum = 1;'));
    expect(await fs.readFile(second, 'utf8')).toBe('export const limit = 2;\n');
  });
});
