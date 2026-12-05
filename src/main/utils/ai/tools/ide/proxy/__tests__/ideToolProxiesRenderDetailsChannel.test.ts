/** IDE 代理 toModelOutput 与渲染细节旁路通道测试。 */

import { readToolRenderDetails } from '../../../../../../../shared/ide/toolRenderDetails';
import { takeToolRenderDetails } from '../../../../../../../shared/ide/toolRenderDetailsChannel';
import type { IdeToolCallInput } from '../../clientTypes';
import type { IdeToolWorkerClient } from '../../IdeToolWorkerClient';
import { createIdeToolProxies } from '../ideToolProxies';

/** 构造按工具返回指定结果对象的 mock worker 客户端 */
function makeMockClient(resultByTool: Record<string, unknown>): IdeToolWorkerClient {
  const callFn = jest.fn(async (input: IdeToolCallInput) => resultByTool[input.tool]);
  return { call: callFn } as unknown as IdeToolWorkerClient;
}

describe('IDE 代理 toModelOutput 渲染细节通道', () => {
  it('edit checkoutNotice：模型输出无尾注，细节登记到旁路通道', async () => {
    const output = {
      content: [{ type: 'text', text: 'Updated src/a.ts' }],
      details: { checkoutNotice: 'Edited worktree: feature (session: main)' },
    };
    const client = makeMockClient({ edit: output });
    const editTool = createIdeToolProxies({ client }).find((tool) => tool.name === 'edit');
    const modelOutput = await editTool?.toModelOutput?.({
      toolCallId: 'tc-edit-channel-1',
      input: {},
      output,
    });
    expect(modelOutput).toEqual({ type: 'text', value: 'Updated src/a.ts' });
    expect(readToolRenderDetails(String((modelOutput as { value: string }).value))).toBeNull();
    expect(takeToolRenderDetails('tc-edit-channel-1')).toEqual({
      checkoutNotice: 'Edited worktree: feature (session: main)',
    });
  });

  it('bash access/changes：模型输出无尾注，细节登记到旁路通道', async () => {
    const output = {
      content: [{ type: 'text', text: 'ran build' }],
      details: {
        access: 'execute',
        changes: [
          {
            tool: 'write',
            args: { path: 'src/a.ts', content: 'a\nb' },
            inner: { resolvedPath: 'src/a.ts' },
          },
        ],
      },
    };
    const client = makeMockClient({ bash: output });
    const bashTool = createIdeToolProxies({ client }).find((tool) => tool.name === 'bash');
    const modelOutput = await bashTool?.toModelOutput?.({
      toolCallId: 'tc-bash-channel-1',
      input: {},
      output,
    });
    expect(modelOutput).toEqual({ type: 'text', value: 'ran build' });
    expect(takeToolRenderDetails('tc-bash-channel-1')).toEqual({
      access: 'execute',
      changes: [
        { path: 'src/a.ts', additions: 2, deletions: 0, newStr: 'a\nb', isNew: true },
      ],
    });
  });

  it('bash exitCode=0：模型输出零变化但登记合法成功码细节', async () => {
    const output = {
      content: [{ type: 'text', text: 'ok' }],
      details: { exitCode: 0 },
    };
    const client = makeMockClient({ bash: output });
    const bashTool = createIdeToolProxies({ client }).find((tool) => tool.name === 'bash');
    const modelOutput = await bashTool?.toModelOutput?.({
      toolCallId: 'tc-none-channel-1',
      input: {},
      output,
    });
    expect(modelOutput).toEqual({ type: 'text', value: 'ok' });
    expect(takeToolRenderDetails('tc-none-channel-1')).toEqual({ exitCode: 0 });
  });

  it('tool_invoke 转发后缀：细节按外部 toolCallId 登记', async () => {
    const output = {
      content: [{ type: 'text', text: 'Updated src/a.ts' }],
      details: { notice: 'Preview deferred' },
    };
    const client = makeMockClient({ edit: output });
    const editTool = createIdeToolProxies({ client }).find((tool) => tool.name === 'edit');
    await editTool?.toModelOutput?.({
      toolCallId: 'outer-call::edit',
      input: {},
      output,
    });
    expect(takeToolRenderDetails('outer-call')).toEqual({ notice: 'Preview deferred' });
    expect(takeToolRenderDetails('outer-call::edit')).toBeUndefined();
  });
});
