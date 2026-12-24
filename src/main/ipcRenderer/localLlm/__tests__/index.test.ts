/**
 * 本地 LLM 模块选择对话框适配测试：可注入 dialog 端口、取消语义与选择对象形状。
 *
 * @jest-environment node
 */

import type { OpenDialogReturnValue } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  pickLocalLlmDatasetInputFile,
  pickLocalLlmModuleFile,
  pickLocalLlmModuleFolder,
  type LocalLlmDialogPort,
  type LocalLlmDialogShowInput,
} from '../index';

// 构造记录调用参数的对话框端口
function createDialogPort(result: OpenDialogReturnValue): {
  port: LocalLlmDialogPort;
  calls: LocalLlmDialogShowInput[];
} {
  const calls: LocalLlmDialogShowInput[] = [];
  const port: LocalLlmDialogPort = {
    async showOpenDialog(input) {
      calls.push(input);
      return result;
    },
  };
  return { port, calls };
}

describe('localLlm dialog adapter', () => {
  it('文件夹选择返回 folder 选择并请求 openDirectory', async () => {
    const { port, calls } = createDialogPort({
      canceled: false,
      filePaths: ['C:/modules/local-llm'],
    });
    const result = await pickLocalLlmModuleFolder({ dialogPort: port });
    expect(result).toEqual({ kind: 'folder', path: 'C:/modules/local-llm' });
    expect(calls).toHaveLength(1);
    expect(calls[0].options.properties).toEqual(['openDirectory']);
    expect(calls[0].options.title).toBeTruthy();
  });

  it('文件选择返回 file 选择并限制可选扩展名', async () => {
    const { port, calls } = createDialogPort({
      canceled: false,
      filePaths: ['C:/modules/local-llm/local-llm-module.json'],
    });
    const result = await pickLocalLlmModuleFile({ dialogPort: port });
    expect(result).toEqual({
      kind: 'file',
      path: 'C:/modules/local-llm/local-llm-module.json',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].options.properties).toEqual(['openFile']);
    const firstFilter = calls[0].options.filters?.[0];
    expect(firstFilter?.extensions).toEqual(['json', 'exe']);
  });

  it('用户取消或空路径时返回 null', async () => {
    const canceledPort = createDialogPort({ canceled: true, filePaths: [] });
    const canceledFolder = await pickLocalLlmModuleFolder({
      dialogPort: canceledPort.port,
    });
    expect(canceledFolder).toBeNull();

    const canceledFile = await pickLocalLlmModuleFile({
      dialogPort: canceledPort.port,
    });
    expect(canceledFile).toBeNull();

    const emptyPort = createDialogPort({ canceled: false, filePaths: [] });
    expect(
      await pickLocalLlmModuleFolder({ dialogPort: emptyPort.port }),
    ).toBeNull();
    expect(
      await pickLocalLlmModuleFile({ dialogPort: emptyPort.port }),
    ).toBeNull();
  });

  it('数据集输入文件读取文本并按扩展名筛选', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dataset-input-'));
    try {
      const file = path.join(dir, 'inputs.jsonl');
      await fs.promises.writeFile(file, '{"input":"a"}\n', 'utf8');
      const { port, calls } = createDialogPort({ canceled: false, filePaths: [file] });
      const result = await pickLocalLlmDatasetInputFile({ dialogPort: port });
      expect(result).toEqual({ text: '{"input":"a"}\n', file });
      expect(calls[0].options.filters?.[0]?.extensions).toEqual(['jsonl', 'csv', 'txt']);
      const canceled = createDialogPort({ canceled: true, filePaths: [] });
      expect(await pickLocalLlmDatasetInputFile({ dialogPort: canceled.port })).toBeNull();
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  });
});
