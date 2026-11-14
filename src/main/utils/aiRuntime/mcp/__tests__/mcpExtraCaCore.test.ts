/**
 * @jest-environment node
 */
// info MCP 自定义 CA 解析与合并单元测试
// info 覆盖内联 PEM、文件路径、环境变量、非法证书与系统根证书合并

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import * as forge from 'node-forge';
import {
  McpExtraCaError,
  mergeCaWithSystemRoots,
  normalizeMcpExtraCaInput,
  resolveMcpExtraCa,
  __resetMcpExtraCaCache,
} from '../mcpExtraCaCore';

// info 复用 Node 自带根证书作为合法 PEM 样本
const VALID_CA = tls.rootCertificates[0];
// info 合法但非证书的 PEM 文本
const INVALID_PEM = '-----BEGIN CERTIFICATE-----\nnot-a-real-cert\n-----END CERTIFICATE-----';

// info 生成不在系统根证书库中的合法 CA 证书
function makeGeneratedCaPem(): string {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ name: 'commonName', value: 'mcp-test-ca' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return forge.pki.certificateToPem(cert).trim();
}

// info 非系统根证书
const GENERATED_CA = makeGeneratedCaPem();

// info 每个用例清理环境变量与缓存
describe('resolveMcpExtraCa', () => {
  let tmpDir: string;
  let originalEnv: string | undefined;

  beforeEach(() => {
    __resetMcpExtraCaCache();
    originalEnv = process.env.NODE_EXTRA_CA_CERTS;
    delete process.env.NODE_EXTRA_CA_CERTS;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-ca-'));
  });

  afterEach(() => {
    __resetMcpExtraCaCache();
    if (originalEnv === undefined) delete process.env.NODE_EXTRA_CA_CERTS;
    else process.env.NODE_EXTRA_CA_CERTS = originalEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('接受内联 PEM 并展开转义换行', () => {
    const result = resolveMcpExtraCa({ pem: VALID_CA.replace(/\n/g, '\\n') });
    expect(result?.source).toBe('inline');
    expect(result?.pem).toContain('-----BEGIN CERTIFICATE-----');
    expect(result?.pem).toBe(VALID_CA.trim());
  });

  it('从文件路径读取 PEM', () => {
    const filePath = path.join(tmpDir, 'corp-ca.pem');
    fs.writeFileSync(filePath, VALID_CA, 'utf8');
    const result = resolveMcpExtraCa({ filePath });
    expect(result?.source).toBe('file');
    expect(result?.pem).toBe(VALID_CA.trim());
  });

  it('环境变量支持文件路径', () => {
    const filePath = path.join(tmpDir, 'env-ca.pem');
    fs.writeFileSync(filePath, VALID_CA, 'utf8');
    process.env.NODE_EXTRA_CA_CERTS = filePath;
    const result = resolveMcpExtraCa();
    expect(result?.source).toBe('env-file');
    expect(result?.pem).toBe(VALID_CA.trim());
  });

  it('未配置时返回 undefined', () => {
    expect(resolveMcpExtraCa()).toBeUndefined();
  });

  it('文件不存在时给出可读错误且包含路径', () => {
    const filePath = path.join(tmpDir, 'missing.pem');
    try {
      resolveMcpExtraCa({ filePath });
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(McpExtraCaError);
      expect((error as McpExtraCaError).code).toBe('CA_FILE_MISSING');
      expect((error as Error).message).toContain(filePath);
    }
  });

  it('非法内联证书抛出可读错误', () => {
    try {
      resolveMcpExtraCa({ pem: INVALID_PEM });
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(McpExtraCaError);
      expect((error as McpExtraCaError).code).toBe('CA_PEM_INVALID');
      expect((error as Error).message).toContain('PEM');
    }
  });

  it('文件内容非法时抛出可读错误', () => {
    const filePath = path.join(tmpDir, 'bad.pem');
    fs.writeFileSync(filePath, INVALID_PEM, 'utf8');
    try {
      resolveMcpExtraCa({ filePath });
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(McpExtraCaError);
      expect((error as McpExtraCaError).code).toBe('CA_PEM_INVALID');
      expect((error as Error).message).toContain(filePath);
    }
  });

  it('文件改写后缓存自动失效', () => {
    const filePath = path.join(tmpDir, 'rotate.pem');
    fs.writeFileSync(filePath, VALID_CA, 'utf8');
    const first = resolveMcpExtraCa({ filePath });
    expect(first?.pem).toBe(VALID_CA.trim());

    process.env.NODE_EXTRA_CA_CERTS = filePath;
    const future = new Date(Date.now() + 5_000);
    fs.utimesSync(filePath, future, future);
    fs.writeFileSync(filePath, tls.rootCertificates[1], 'utf8');
    fs.utimesSync(filePath, future, future);

    const second = resolveMcpExtraCa();
    expect(second?.pem).toBe(tls.rootCertificates[1].trim());
  });
});

// info 服务器配置字符串按内容类型归一化
describe('normalizeMcpExtraCaInput', () => {
  it('空值返回 undefined', () => {
    expect(normalizeMcpExtraCaInput()).toBeUndefined();
    expect(normalizeMcpExtraCaInput('   ')).toBeUndefined();
  });

  it('含 PEM 头视为内联证书', () => {
    expect(normalizeMcpExtraCaInput(VALID_CA)).toEqual({ pem: VALID_CA.trim() });
  });

  it('普通字符串视为文件路径', () => {
    expect(normalizeMcpExtraCaInput('/etc/mcp/ca.pem')).toEqual({ filePath: '/etc/mcp/ca.pem' });
  });
});

// info 系统根证书与自定义 CA 合并
describe('mergeCaWithSystemRoots', () => {
  it('未配置自定义 CA 时返回 undefined', () => {
    expect(mergeCaWithSystemRoots()).toBeUndefined();
  });

  it('自定义 CA 追加在系统根证书之后', () => {
    const merged = mergeCaWithSystemRoots(GENERATED_CA);
    expect(merged).toBeDefined();
    expect(merged?.length).toBe(tls.rootCertificates.length + 1);
    expect(merged?.slice(0, tls.rootCertificates.length)).toEqual([...tls.rootCertificates]);
    expect(merged?.[merged.length - 1]).toBe(GENERATED_CA);
  });

  it('重复证书不重复追加', () => {
    const merged = mergeCaWithSystemRoots(tls.rootCertificates[0].trim());
    expect(merged?.length).toBe(tls.rootCertificates.length);
  });
});
