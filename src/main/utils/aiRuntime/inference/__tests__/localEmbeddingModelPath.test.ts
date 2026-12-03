import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveLocalEmbeddingModelRepo } from '../localEmbeddingModelPath';

const repo = 'onnx-community/Qwen3-Embedding-0.6B-ONNX';
const readyFile = 'model_quantized.onnx';

describe('resolveLocalEmbeddingModelRepo', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'embed-path-'));
  const base = path.join(root, ...repo.split('/'));

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('命中 main 快照', () => {
    fs.rmSync(base, { recursive: true, force: true });
    const onnx = path.join(base, 'main', 'onnx');
    fs.mkdirSync(onnx, { recursive: true });
    fs.writeFileSync(path.join(onnx, readyFile), 'x');
    expect(
      resolveLocalEmbeddingModelRepo({
        modelsRootDir: root,
        repo,
        readyFile,
      }),
    ).toBe(path.join(base, 'main'));
  });

  it('命中直接目录', () => {
    fs.rmSync(base, { recursive: true, force: true });
    const onnx = path.join(base, 'onnx');
    fs.mkdirSync(onnx, { recursive: true });
    fs.writeFileSync(path.join(onnx, readyFile), 'x');
    expect(
      resolveLocalEmbeddingModelRepo({
        modelsRootDir: root,
        repo,
        readyFile,
      }),
    ).toBe(base);
  });

  it('缺失回退 repo', () => {
    fs.rmSync(base, { recursive: true, force: true });
    expect(
      resolveLocalEmbeddingModelRepo({
        modelsRootDir: root,
        repo,
        readyFile,
      }),
    ).toBe(repo);
  });
});
