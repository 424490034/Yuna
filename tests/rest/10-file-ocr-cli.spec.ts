/**
 * 文件处理 / OCR / 编码 CLI / 本地模型 测试
 *
 * - file-processor 配置与作业管理（宽松断言：参数校验不崩溃 + 结构）
 * - ocr process / process-chat（宽松断言：特殊字符输入不崩溃）
 * - code-cli 配置读取（只读）+ check-version + resolve-provider
 * - local-model status（只读）
 */

import { resolveServerPort } from './helpers/serverEnv';
import { postApi } from './helpers/http';

describe('文件处理 /ai/file-processor', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
    if (serviceDown) {
      console.warn(
        '[10] nodeServer 不可用，文件处理/OCR/CLI 测试整组跳过。请启动应用后重试。',
      );
    }
  }, 130_000);

  it('check-availability 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/file-processor/check-availability', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('config 未映射端点（仅验证不 5xx 崩溃）', async () => {
    if (serviceDown || port === null) {
      return;
    }
    // config 端点在 LogicStrategyPattern 中未注册 handler（幽灵端点），
    // 此处仅验证请求不会导致服务崩溃（状态码 < 500）
    const { status } = await postApi(port, '/ai/file-processor/config', {}, 15_000);
    expect(status).toBeLessThan(500);
  }, 20_000);

  it('list-capabilities 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/file-processor/list-capabilities', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('list-jobs 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/file-processor/list-jobs', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('start-job 参数缺失不崩溃', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status } = await postApi(port, '/ai/file-processor/start-job', {}, 15_000);
    expect(status).toBeLessThan(500);
  }, 20_000);

  it('document-to-markdown 参数缺失不崩溃', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status } = await postApi(port, '/ai/file-processor/document-to-markdown', {}, 20_000);
    expect(status).toBeLessThan(500);
  }, 25_000);
});

describe('OCR /ai/ocr', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  it('process 参数缺失不崩溃', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status } = await postApi(port, '/ai/ocr/process', {}, 20_000);
    expect(status).toBeLessThan(500);
  }, 25_000);

  it('process-chat 特殊字符输入不崩溃', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status } = await postApi(port, '/ai/ocr/process-chat', {
      image: '@#$+',
    }, 20_000);
    expect(status).toBeLessThan(500);
  }, 25_000);
});

describe('编码 CLI /ai/code-cli', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  it('get-config 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/code-cli/get-config', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('get-config-lite 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/code-cli/get-config-lite', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('get-available-terminals 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/code-cli/get-available-terminals', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('check-version 未知工具返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status } = await postApi(port, '/ai/code-cli/check-version', {
      toolId: 'claude',
    }, 20_000);
    expect(status).toBeLessThan(500);
  }, 25_000);
});

describe('本地模型 /ai/local-model', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
  }, 130_000);

  it('status 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/local-model/status', {
      kind: 'ocr',
    }, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);
});
