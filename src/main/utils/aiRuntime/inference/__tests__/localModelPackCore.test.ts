// info 本地模型整合包核心测试
// info 覆盖清单校验、资源校验、挂载恢复与按模型语音标记

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  LOCAL_MODEL_PACK_SCHEMA_VERSION,
  comparePackVersions,
  latestPackRelease,
  type LocalModelPackManifest,
} from '../../../../../shared/ide/localModelPack';
import {
  parsePackManifest,
  validatePackResources,
} from '../localModelPackValidate';
import {
  mountDirectory,
  mountEmbeddingDirectory,
  unmountRecord,
} from '../localModelPackFs';
import {
  readVoiceModelMarker,
  writeVoiceMarker,
} from '../externalModelFs';

/** 创建临时目录 */
function tempDir(name: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `yuan-pack-${name}-`));
}

/** 写文件 */
function touch(file: string, content = 'x'): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** 构造基础清单 */
function manifest(resources: LocalModelPackManifest['resources']): LocalModelPackManifest {
  return {
    schemaVersion: LOCAL_MODEL_PACK_SCHEMA_VERSION,
    packVersion: '1.0.0',
    platform: 'universal',
    resources,
  };
}

describe('本地模型整合包核心', () => {
  it('比较语义版本并读取最新版本', () => {
    expect(comparePackVersions('1.2.0', '1.1.9')).toBe(1);
    expect(comparePackVersions('1.0.0', '1.0.0')).toBe(0);
    expect(comparePackVersions('0.9.9', '1.0.0')).toBe(-1);
    expect(latestPackRelease()?.version).toBe('1.0.0');
  });

  it('拒绝不兼容版本、平台与未知模型', () => {
    expect(parsePackManifest({ schemaVersion: 99, packVersion: '1', resources: { ocr: true } }).error)
      .toBe('整合包清单版本不兼容');
    expect(
      parsePackManifest({
        schemaVersion: LOCAL_MODEL_PACK_SCHEMA_VERSION,
        packVersion: '1',
        platform: 'unknown',
        resources: { ocr: true },
      }).error,
    ).toBe('整合包平台与当前设备不匹配');
    expect(
      parsePackManifest({
        schemaVersion: LOCAL_MODEL_PACK_SCHEMA_VERSION,
        packVersion: '1',
        resources: { stt: ['huge'] },
      }).error,
    ).toBe('整合包资源声明包含未知模型');
  });

  it('校验可用与缺失资源', () => {
    const root = tempDir('validate');
    touch(path.join(root, 'ocr', 'paddleocr', 'PP-OCRv6_medium_det.onnx'));
    touch(path.join(root, 'ocr', 'paddleocr', 'PP-OCRv6_medium_rec.onnx'));
    touch(path.join(root, 'ocr', 'paddleocr', 'ppocrv6_dict.txt'));
    const result = validatePackResources(
      root,
      manifest({ ocr: true, stt: ['tiny'], embedding: true }),
    );
    expect(result.find((item) => item.key === 'ocr')?.ok).toBe(true);
    expect(result.find((item) => item.key === 'stt:tiny')?.ok).toBe(false);
    expect(result.find((item) => item.key === 'embedding')?.ok).toBe(false);
  });

  it('挂载目录后清除会恢复原目录', async () => {
    const root = tempDir('mount');
    const link = path.join(root, 'link');
    const target = path.join(root, 'target');
    fs.mkdirSync(link);
    touch(path.join(link, 'old.txt'));
    touch(path.join(target, 'new.txt'));
    const record = await mountDirectory(link, target);
    expect(fs.existsSync(path.join(link, 'new.txt'))).toBe(true);
    expect(record.backupPath).toBeTruthy();
    await unmountRecord(record);
    expect(fs.existsSync(path.join(link, 'old.txt'))).toBe(true);
    expect(fs.existsSync(path.join(link, 'new.txt'))).toBe(false);
  });

  it('Embedding 同时接入 main/master 并恢复原目录', async () => {
    const root = tempDir('embedding');
    const link = path.join(root, 'repo');
    const target = path.join(root, 'target');
    touch(path.join(target, 'config.json'), '{}');
    touch(path.join(target, 'model_quantized.onnx'));
    const record = await mountEmbeddingDirectory(link, target);
    expect(fs.existsSync(path.join(link, 'main', 'model_quantized.onnx'))).toBe(true);
    expect(fs.existsSync(path.join(link, 'master', 'config.json'))).toBe(true);
    await unmountRecord(record);
    expect(fs.existsSync(link)).toBe(false);
  });

  it('按模型写入语音就绪标记', async () => {
    const root = tempDir('marker');
    await writeVoiceMarker(root, 'base', 'Xenova/whisper-base');
    const marker = await readVoiceModelMarker(root, 'base');
    expect(marker?.modelId).toBe('base');
    expect(marker?.repo).toBe('Xenova/whisper-base');
    expect(fs.existsSync(path.join(root, '.ready.json'))).toBe(true);
  });
});
