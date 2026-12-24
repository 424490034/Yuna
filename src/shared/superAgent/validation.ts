/**
 * Super Agent 模块清单的结构与语义校验。
 */
import * as z from 'zod';
import {
  SUPER_AGENT_ARCHS,
  SUPER_AGENT_HOST_PROTOCOL_VERSION,
  SUPER_AGENT_MODULE_ID_REGEX,
  SUPER_AGENT_MODULE_KIND,
  SUPER_AGENT_MODULE_SCHEMA_VERSION,
  SUPER_AGENT_MODULE_VERSION_REGEX,
  SUPER_AGENT_PLATFORMS,
  SUPER_AGENT_SAFE_RELATIVE_PATH_REGEX,
  SUPER_AGENT_SHA256_REGEX,
  createSuperAgentFault,
  type SuperAgentFaultCode,
  type SuperAgentModuleManifest,
  type SuperAgentResult,
} from './contracts';

// 构造失败结果
function failure<T>(
  code: SuperAgentFaultCode,
  detail: Record<string, string | number | boolean | null> | null = null,
): SuperAgentResult<T> {
  return { ok: false, fault: createSuperAgentFault({ code, detail }) };
}

// 宿主协议范围
export const superAgentHostProtocolSchema = z
  .object({
    min: z.number().int().min(0),
    max: z.number().int().min(0),
  })
  .strict();

// 模块清单结构
export const superAgentModuleManifestSchema: z.ZodType<SuperAgentModuleManifest> = z
  .object({
    kind: z.literal(SUPER_AGENT_MODULE_KIND),
    schemaVersion: z.literal(SUPER_AGENT_MODULE_SCHEMA_VERSION),
    moduleId: z.string().regex(SUPER_AGENT_MODULE_ID_REGEX),
    moduleVersion: z.string().regex(SUPER_AGENT_MODULE_VERSION_REGEX),
    hostProtocol: superAgentHostProtocolSchema,
    platform: z.enum(SUPER_AGENT_PLATFORMS),
    arch: z.enum(SUPER_AGENT_ARCHS),
    entrypoint: z.string().regex(SUPER_AGENT_SAFE_RELATIVE_PATH_REGEX),
    files: z
      .array(
        z
          .object({
            path: z.string().regex(SUPER_AGENT_SAFE_RELATIVE_PATH_REGEX),
            sha256: z.string().regex(SUPER_AGENT_SHA256_REGEX),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

// 签名文件结构
export const superAgentManifestSignatureSchema = z
  .object({
    algorithm: z.literal('ed25519'),
    keyId: z.string().min(1).max(128),
    signature: z
      .string()
      .min(1)
      .max(1024)
      .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
  })
  .strict();

// 解析并做跨字段校验
export function parseSuperAgentModuleManifest(
  raw: unknown,
): SuperAgentResult<SuperAgentModuleManifest> {
  const parsed = superAgentModuleManifestSchema.safeParse(raw);
  if (!parsed.success) {
    return failure('module_manifest_invalid', { reason: 'manifest_shape_invalid' });
  }
  const manifest = parsed.data;
  const seen = new Set<string>();
  for (const file of manifest.files) {
    if (seen.has(file.path)) {
      return failure('module_manifest_invalid', { reason: 'duplicate_file_path' });
    }
    seen.add(file.path);
  }
  if (!seen.has(manifest.entrypoint)) {
    return failure('module_entrypoint_invalid', { reason: 'entrypoint_not_in_files' });
  }
  if (manifest.hostProtocol.min > manifest.hostProtocol.max) {
    return failure('module_manifest_invalid', { reason: 'invalid_host_protocol_range' });
  }
  return { ok: true, value: manifest };
}

// 判断清单是否兼容当前宿主平台与协议
export function validateSuperAgentModuleForHost(input: {
  manifest: SuperAgentModuleManifest;
  platform: string;
  arch: string;
  protocolVersion?: number;
}): SuperAgentResult<SuperAgentModuleManifest> {
  const { manifest } = input;
  if (manifest.platform !== input.platform || manifest.arch !== input.arch) {
    return failure('module_platform_unsupported', {
      platform: manifest.platform,
      arch: manifest.arch,
    });
  }
  const protocolVersion = input.protocolVersion ?? SUPER_AGENT_HOST_PROTOCOL_VERSION;
  if (
    protocolVersion < manifest.hostProtocol.min ||
    protocolVersion > manifest.hostProtocol.max
  ) {
    return failure('module_protocol_unsupported', {
      host_protocol: protocolVersion,
    });
  }
  return { ok: true, value: manifest };
}
