// info OAuth PKCE（S256）生成：Web Crypto 实现，跨平台可用

// info PKCE 码对
export interface OmpPkcePair {
  // info 随机 code verifier
  verifier: string;
  // info S256 code challenge
  challenge: string;
}

// info verifier 随机字节数（96 字节，base64url 后约 128 字符）
const PKCE_VERIFIER_BYTES = 96;

// info 字节数组转 base64url
function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

// info 生成 PKCE verifier 与 S256 challenge
export async function generateOmpPkce(): Promise<OmpPkcePair> {
  const verifierBytes = new Uint8Array(PKCE_VERIFIER_BYTES);
  globalThis.crypto.getRandomValues(verifierBytes);
  const verifier = toBase64Url(verifierBytes);
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  return {
    verifier,
    challenge: toBase64Url(new Uint8Array(digest)),
  };
}

// info 生成 OAuth state（随机 UUID）
export function createOmpOAuthState(): string {
  return globalThis.crypto.randomUUID();
}
