/**
 * magicEditToolRuntime 测试 — 真实临时文件的多文件编辑、逐文件失败、原子回滚、审批与陈旧检测
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { guardBracketBalance } from '../../editSyntaxGuardCore';
import { runMagicEditPayload } from '../magicEditToolRuntime';
import type { MagicCompleter } from '../magicTypes';

/** 示例源码（九行含末尾空行） */
const SOURCE = [
  'function total(items: number[]) {',
  '\tlet sum = 0;',
  '\tfor (const item of items) {',
  '\t\tsum += item;',
  '\t}',
  '\tconsole.log(sum);',
  '\treturn sum;',
  '}',
  '',
].join('\n');

/** 创建隔离临时工作区 */
async function makeWorkspace(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-magic-edit-'));
}

/** 脚本化完成器：按顺序或按请求内容取回复，并记录请求 */
function scriptedCompleter(
  answer: (request: string) => string,
): { complete: MagicCompleter; requests: string[] } {
  const requests: string[] = [];
  const complete: MagicCompleter = async (request) => {
    requests.push(request);
    return { text: answer(request), truncated: false };
  };
  return { complete, requests };
}

/** 按顺序取回复的完成器（回复耗尽时抛错） */
function sequenceCompleter(replies: string[]): { complete: MagicCompleter; requests: string[] } {
  const requests: string[] = [];
  const pending = [...replies];
  const complete: MagicCompleter = async (request) => {
    requests.push(request);
    const reply = pending.shift();
    if (reply === undefined) {
      throw new Error('模型被请求了比脚本更多的回复');
    }
    return { text: reply, truncated: false };
  };
  return { complete, requests };
}

describe('runMagicEditPayload 多文件编排', () => {
  it('在真实文件上应用单个文件改动并返回 diff', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'sample.ts');
    await fsp.writeFile(file, SOURCE, 'utf8');
    const { complete } = scriptedCompleter(() => '["sub",7,"sum;","sum + 1;"]');

    const result = await runMagicEditPayload('# sample.ts\n- Make total return sum + 1.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
    });

    expect(result.isError).toBeFalsy();
    expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE.replace('return sum;', 'return sum + 1;'));
    expect(result.details.diff).toContain('return sum + 1;');
    expect(result.details.perFileResults).toHaveLength(1);
    expect(result.details.perFileResults[0].isError).toBeUndefined();
  });

  it('多文件各自应用，互不影响', async () => {
    const workspace = await makeWorkspace();
    const first = path.join(workspace, 'first.ts');
    const second = path.join(workspace, 'second.ts');
    await fsp.writeFile(first, SOURCE, 'utf8');
    await fsp.writeFile(second, 'export const limit = 1;\n', 'utf8');
    const { complete, requests } = scriptedCompleter((request) =>
      request.includes('File `second.ts`') ? '["sub",1,"1","2"]' : '["sub",2,"= 0","= 1"]',
    );

    const result = await runMagicEditPayload(
      '# first.ts\n- Start the sum at 1.\n# second.ts\n- Raise the limit to 2.',
      { workspaceRoot: workspace, complete, modelName: 'test-model' },
    );

    expect(requests).toHaveLength(2);
    expect(await fsp.readFile(first, 'utf8')).toBe(SOURCE.replace('let sum = 0;', 'let sum = 1;'));
    expect(await fsp.readFile(second, 'utf8')).toBe('export const limit = 2;\n');
    expect(result.isError).toBeFalsy();
    expect(result.details.perFileResults.map((entry) => entry.path).sort()).toEqual([
      'first.ts',
      'second.ts',
    ]);
  });

  it('部分失败：成功文件落盘，失败文件保持原样并逐文件汇报', async () => {
    const workspace = await makeWorkspace();
    const first = path.join(workspace, 'first.ts');
    const second = path.join(workspace, 'second.ts');
    await fsp.writeFile(first, SOURCE, 'utf8');
    await fsp.writeFile(second, 'export const limit = 1;\n', 'utf8');
    const { complete } = scriptedCompleter((request) =>
      request.includes('File `second.ts`')
        ? 'CANNOT: there is no `drain` function here'
        : '["sub",2,"= 0","= 1"]',
    );

    const result = await runMagicEditPayload(
      '# first.ts\n- Start the sum at 1.\n# second.ts\n- Remove `drain`.',
      { workspaceRoot: workspace, complete, modelName: 'test-model' },
    );

    expect(await fsp.readFile(first, 'utf8')).toBe(SOURCE.replace('let sum = 0;', 'let sum = 1;'));
    expect(await fsp.readFile(second, 'utf8')).toBe('export const limit = 1;\n');
    // 一个文件成功，整体不算错误；失败文件单独标注
    expect(result.isError).toBeFalsy();
    const text = result.content.map((part) => part.text).join('\n');
    expect(text).toContain('[second.ts] not applied');
    expect(text).toContain('drain');
    expect(result.details.perFileResults.map((entry) => [entry.path, entry.isError === true])).toEqual([
      ['first.ts', false],
      ['second.ts', true],
    ]);
  });

  it('单文件内后续操作失败时整体不落盘（原子回滚）', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'sample.ts');
    await fsp.writeFile(file, SOURCE, 'utf8');
    const failing = '["sub",2,"0","1"]\n["sub",7,"no such text","x"]';
    const { complete, requests } = sequenceCompleter([failing, failing, failing]);

    const result = await runMagicEditPayload('# sample.ts\n- Change the sum.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
    });

    expect(requests).toHaveLength(3);
    expect(result.isError).toBe(true);
    expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE);
    expect(result.content.map((part) => part.text).join('\n')).toContain('the file is unchanged');
  });

  it('逐文件审批被拒绝时不写入该文件', async () => {
    const workspace = await makeWorkspace();
    const first = path.join(workspace, 'first.ts');
    const second = path.join(workspace, 'second.ts');
    await fsp.writeFile(first, SOURCE, 'utf8');
    await fsp.writeFile(second, 'export const limit = 1;\n', 'utf8');
    const { complete } = scriptedCompleter(() => '["sub",2,"= 0","= 1"]');

    const result = await runMagicEditPayload('# first.ts\n- Start at 1.\n# second.ts\n- Start at 1.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
      approve: async (section) => section.path === 'first.ts',
    });

    expect(await fsp.readFile(first, 'utf8')).toBe(SOURCE.replace('let sum = 0;', 'let sum = 1;'));
    expect(await fsp.readFile(second, 'utf8')).toBe('export const limit = 1;\n');
    expect(result.content.map((part) => part.text).join('\n')).toContain('用户未批准');
  });
});

describe('runMagicEditPayload 原生 magic 与回退', () => {
  it('worker 版本满足门槛时走原生 magic，不调用本地完成器', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'sample.ts');
    await fsp.writeFile(file, SOURCE, 'utf8');
    let localCalls = 0;
    const complete: MagicCompleter = async () => {
      localCalls += 1;
      return { text: '["sub",7,"sum;","sum + 1;"]', truncated: false };
    };
    const runNative = async (input: string): Promise<unknown> => {
      expect(input).toContain('# sample.ts');
      const after = SOURCE.replace('return sum;', 'return sum + 1;');
      await fsp.writeFile(file, after, 'utf8');
      return {
        content: [{ type: 'text', text: 'Updated sample.ts.' }],
        details: {
          diff: `+${'return sum + 1;'}`,
          perFileResults: [{ path: 'sample.ts', diff: 'return sum + 1;' }],
        },
      };
    };

    const result = await runMagicEditPayload('# sample.ts\n- Return sum + 1.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
      worker: { engineVersion: '19.1.0', runNative },
    });

    expect(localCalls).toBe(0);
    expect(result.details.runtime?.mode).toBe('native');
    expect(result.details.diff).toContain('return sum + 1;');
    expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE.replace('return sum;', 'return sum + 1;'));
  });

  it('worker 版本过低时回退本地完成器并写明原因', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'sample.ts');
    await fsp.writeFile(file, SOURCE, 'utf8');
    let nativeCalls = 0;
    const { complete } = scriptedCompleter(() => '["sub",7,"sum;","sum + 1;"]');

    const result = await runMagicEditPayload('# sample.ts\n- Return sum + 1.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
      worker: {
        engineVersion: '18.20.2',
        runNative: async () => {
          nativeCalls += 1;
          throw new Error('不应调用原生入口');
        },
      },
    });

    expect(nativeCalls).toBe(0);
    expect(result.details.runtime?.mode).toBe('local');
    expect(result.details.runtime?.reason).toContain('18.20.2');
    expect(result.content.map((part) => part.text).join('\n')).toContain('[magic]');
    expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE.replace('return sum;', 'return sum + 1;'));
  });

  it('原生入口失败时仅该文件回退本地完成器并记录原因', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'sample.ts');
    await fsp.writeFile(file, SOURCE, 'utf8');
    const { complete, requests } = scriptedCompleter(() => '["sub",7,"sum;","sum + 1;"]');

    const result = await runMagicEditPayload('# sample.ts\n- Return sum + 1.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
      worker: {
        engineVersion: '19.1.0',
        runNative: async () => {
          throw new Error('`edit.mode: magic` needs a model');
        },
      },
    });

    expect(requests).toHaveLength(1);
    expect(result.details.runtime?.mode).toBe('native');
    expect(result.details.runtime?.fallbacks?.[0]).toContain('needs a model');
    expect(result.details.perFileResults[0].isError).toBeUndefined();
    expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE.replace('return sum;', 'return sum + 1;'));
  });

  it('原生失败且本地回退失败时逐文件汇总两侧原因', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'sample.ts');
    await fsp.writeFile(file, SOURCE, 'utf8');
    const failing: MagicCompleter = async () => {
      throw new Error('本地模型不可用');
    };

    const result = await runMagicEditPayload('# sample.ts\n- Return sum + 1.', {
      workspaceRoot: workspace,
      complete: failing,
      modelName: 'test-model',
      worker: {
        engineVersion: '19.1.0',
        runNative: async () => {
          throw new Error('原生模型未配置');
        },
      },
    });

    expect(result.isError).toBe(true);
    expect(result.details.perFileResults[0].isError).toBe(true);
    expect(result.details.perFileResults[0].errorText).toContain('原生模型未配置');
    expect(result.details.perFileResults[0].errorText).toContain('本地模型不可用');
    expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE);
  });
});

describe('runMagicEditPayload 边界', () => {
  it('模型作答期间文件被外部修改时拒绝应用', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'sample.ts');
    await fsp.writeFile(file, SOURCE, 'utf8');
    const changed = SOURCE.replace('let sum = 0;', 'let sum = 10;');
    const { complete } = scriptedCompleter(() => {
      // 读取与落盘之间，外部保存了新版本
      fs.writeFileSync(file, changed, 'utf8');
      return '["delete",6,6]';
    });

    const result = await runMagicEditPayload('# sample.ts\n- Delete the console.log line.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
    });

    expect(result.isError).toBe(true);
    expect(await fsp.readFile(file, 'utf8')).toBe(changed);
    expect(result.content.map((part) => part.text).join('\n')).toContain('changed while the model was answering');
  });

  it('改后语法不合法时回退给模型并应用修正', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'sample.js');
    await fsp.writeFile(file, SOURCE, 'utf8');
    // 第一次删除 for 的开头与循环体，留下孤立闭合括号；第二次删除整个 for 块
    const { complete, requests } = sequenceCompleter(['["delete",3,4]', '["delete",3,5]']);

    const result = await runMagicEditPayload('# sample.js\n- Remove the loop.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
      parses: async (code) => guardBracketBalance(code).ok,
    });

    expect(requests).toHaveLength(2);
    expect(requests[1]).toContain('no longer parses');
    expect(result.isError).toBeFalsy();
    expect(await fsp.readFile(file, 'utf8')).toBe(
      SOURCE.replace('\tfor (const item of items) {\n\t\tsum += item;\n\t}\n', ''),
    );
  });

  it('删除跨越代码块的范围先被质疑，重复后才应用', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'sample.ts');
    await fsp.writeFile(file, SOURCE, 'utf8');
    const { complete, requests } = sequenceCompleter(['["delete",3,6]', '["delete",3,6]']);

    const result = await runMagicEditPayload('# sample.ts\n- Delete the loop and the log.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
    });

    expect(requests).toHaveLength(2);
    expect(requests[1]).toContain('line 3 opens a block that ends on line 5');
    expect(result.isError).toBeFalsy();
    expect(await fsp.readFile(file, 'utf8')).toBe(
      'function total(items: number[]) {\n\tlet sum = 0;\n\treturn sum;\n}\n',
    );
  });

  it('拒绝越出工作区的路径', async () => {
    const workspace = await makeWorkspace();
    const outside = path.join(workspace, '..', 'outside-magic.ts');
    const { complete } = scriptedCompleter(() => '["delete",1,1]');

    const result = await runMagicEditPayload('# ../outside-magic.ts\n- Delete the first line.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
    });

    expect(result.isError).toBe(true);
    expect(fs.existsSync(outside)).toBe(false);
    expect(result.content.map((part) => part.text).join('\n')).toContain('outside the workspace');
  });

  it('拒绝远程 URL 目标', async () => {
    const workspace = await makeWorkspace();
    const { complete } = scriptedCompleter(() => '["delete",1,1]');
    const result = await runMagicEditPayload('# xd://device/file.ts\n- Delete the first line.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
    });
    expect(result.isError).toBe(true);
    expect(result.content.map((part) => part.text).join('\n')).toContain('not a local file');
  });

  it('拒绝二进制文件', async () => {
    const workspace = await makeWorkspace();
    const file = path.join(workspace, 'blob.ts');
    await fsp.writeFile(file, 'a\0b', 'utf8');
    const { complete } = scriptedCompleter(() => '["delete",1,1]');
    const result = await runMagicEditPayload('# blob.ts\n- Delete the first line.', {
      workspaceRoot: workspace,
      complete,
      modelName: 'test-model',
    });
    expect(result.isError).toBe(true);
    expect(result.content.map((part) => part.text).join('\n')).toContain('is binary');
  });
});
