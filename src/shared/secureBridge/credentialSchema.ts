// 凭证文档的严格结构校验
// 任何字段缺失、多余或类型不符都整体拒绝，不做部分修复

import { fromBase64Url } from './canonical';

/** 凭证状态 */
export type CredentialState = 'provisional' | 'committed';

/** 凭证主体，独立浏览器配置视为不同主体 */
export interface CredentialPrincipal {
  browser: string;
  verifiedOrigin: string;
  installationId: string;
}

/** 持久化凭证记录 */
export interface StoredCredential {
  credentialId: string;
  mutualKey: string;
  principal: CredentialPrincipal;
  state: CredentialState;
  createdAt: number;
  committedAt: number | null;
}

/** 凭证文档 */
export interface CredentialDocument {
  version: 1;
  credentials: StoredCredential[];
}

/** 文档结构不合法时抛出 */
export class CredentialSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CredentialSchemaError';
  }
}

const DOCUMENT_VERSION = 1;
const MAX_CREDENTIALS = 16384;
const MAX_BROWSER_LENGTH = 32;
const MAX_ORIGIN_LENGTH = 512;
const MAX_INSTALLATION_ID_LENGTH = 256;
const MUTUAL_KEY_BYTES = 32;

const CREDENTIAL_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const BROWSER_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;

const DOCUMENT_KEYS = ['version', 'credentials'];
const CREDENTIAL_KEYS = [
  'credentialId',
  'mutualKey',
  'principal',
  'state',
  'createdAt',
  'committedAt',
];
const PRINCIPAL_KEYS = ['browser', 'verifiedOrigin', 'installationId'];

/** 判断是否为非数组对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 要求对象键集合与预期完全一致 */
function assertExactKeys(
  record: Record<string, unknown>,
  expected: readonly string[],
  field: string,
): void {
  const actual = Object.keys(record).sort();
  const normalized = [...expected].sort();
  if (
    actual.length !== normalized.length ||
    actual.some((key, index) => key !== normalized[index])
  ) {
    throw new CredentialSchemaError(`${field} has unexpected keys`);
  }
}

/** 校验非空且不超长的字符串 */
function assertString(
  value: unknown,
  field: string,
  maxLength: number,
): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    throw new CredentialSchemaError(`${field} is invalid`);
  }
  return value;
}

/** 校验安全非负整数 */
function assertTimestamp(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new CredentialSchemaError(`${field} is invalid`);
  }
  return value;
}

/** 校验来源为带主机的绝对 URL */
function assertOrigin(value: unknown): string {
  const origin = assertString(value, 'principal.verifiedOrigin', MAX_ORIGIN_LENGTH);
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new CredentialSchemaError('principal.verifiedOrigin is invalid');
  }
  if (parsed.hostname.length === 0) {
    throw new CredentialSchemaError('principal.verifiedOrigin is invalid');
  }
  return origin;
}

/** 校验并规范化凭证主体 */
function parsePrincipal(value: unknown): CredentialPrincipal {
  if (!isRecord(value)) {
    throw new CredentialSchemaError('principal is invalid');
  }
  assertExactKeys(value, PRINCIPAL_KEYS, 'principal');
  const browser = assertString(value.browser, 'principal.browser', MAX_BROWSER_LENGTH);
  if (!BROWSER_PATTERN.test(browser)) {
    throw new CredentialSchemaError('principal.browser is invalid');
  }
  return {
    browser,
    verifiedOrigin: assertOrigin(value.verifiedOrigin),
    installationId: assertString(
      value.installationId,
      'principal.installationId',
      MAX_INSTALLATION_ID_LENGTH,
    ),
  };
}

/** 校验交互密钥必须为 32 字节的 base64url */
function parseMutualKey(value: unknown): string {
  if (typeof value !== 'string') {
    throw new CredentialSchemaError('mutualKey is invalid');
  }
  let decoded: Uint8Array;
  try {
    decoded = fromBase64Url(value);
  } catch {
    throw new CredentialSchemaError('mutualKey is invalid');
  }
  if (decoded.length !== MUTUAL_KEY_BYTES) {
    throw new CredentialSchemaError('mutualKey is invalid');
  }
  return value;
}

/** 校验并规范化凭证主体，供写入路径复用 */
export function parseCredentialPrincipal(value: unknown): CredentialPrincipal {
  return parsePrincipal(value);
}

/** 校验单条凭证，并保证状态与提交时间一致 */
export function parseCredential(value: unknown): StoredCredential {
  if (!isRecord(value)) {
    throw new CredentialSchemaError('credential is invalid');
  }
  assertExactKeys(value, CREDENTIAL_KEYS, 'credential');
  if (typeof value.credentialId !== 'string' || !CREDENTIAL_ID_PATTERN.test(value.credentialId)) {
    throw new CredentialSchemaError('credentialId is invalid');
  }
  if (value.state !== 'provisional' && value.state !== 'committed') {
    throw new CredentialSchemaError('credential state is invalid');
  }
  const createdAt = assertTimestamp(value.createdAt, 'createdAt');
  let committedAt: number | null;
  if (value.state === 'committed') {
    committedAt = assertTimestamp(value.committedAt, 'committedAt');
    if (committedAt < createdAt) {
      throw new CredentialSchemaError('committedAt precedes createdAt');
    }
  } else if (value.committedAt !== null) {
    throw new CredentialSchemaError('provisional credential must not be committed');
  } else {
    committedAt = null;
  }
  return {
    credentialId: value.credentialId,
    mutualKey: parseMutualKey(value.mutualKey),
    principal: parsePrincipal(value.principal),
    state: value.state,
    createdAt,
    committedAt,
  };
}

/** 校验整份文档：版本、规模、唯一编号与每主体唯一已提交凭证 */
export function parseCredentialDocument(raw: unknown): CredentialDocument {
  if (!isRecord(raw)) {
    throw new CredentialSchemaError('credential document is invalid');
  }
  assertExactKeys(raw, DOCUMENT_KEYS, 'credential document');
  if (raw.version !== DOCUMENT_VERSION) {
    throw new CredentialSchemaError('credential document version is unsupported');
  }
  if (!Array.isArray(raw.credentials) || raw.credentials.length > MAX_CREDENTIALS) {
    throw new CredentialSchemaError('credential list is invalid');
  }
  const credentials = raw.credentials.map(parseCredential);
  const ids = new Set<string>();
  const committed = new Set<string>();
  for (const credential of credentials) {
    if (ids.has(credential.credentialId)) {
      throw new CredentialSchemaError('credentialId is duplicated');
    }
    ids.add(credential.credentialId);
    if (credential.state === 'committed') {
      const key = principalKey(credential.principal);
      if (committed.has(key)) {
        throw new CredentialSchemaError('principal has multiple committed credentials');
      }
      committed.add(key);
    }
  }
  return { version: DOCUMENT_VERSION, credentials };
}

/** 生成主体去重键，JSON 元组避免分隔符拼接碰撞 */
export function principalKey(principal: CredentialPrincipal): string {
  return JSON.stringify([
    principal.browser,
    principal.verifiedOrigin,
    principal.installationId,
  ]);
}
