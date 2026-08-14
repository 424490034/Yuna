// info 解析错误消息脱敏（smol-toml 错误内嵌源码 codeblock，可能包含真实密钥）

const BEARER_TOKEN_PATTERN = /\bBearer\s+\S+/gi;

// 三引号模式必须排在裸值兜底之前——否则多行 TOML 密钥只脱敏到首个内嵌换行。
// 裸值兜底有意消费整行剩余部分（而非单个 token）：
// 畸形的源行可能把真实密钥放在损坏/空的引号值之后（如 `api_key = "" sk-real-secret`），
// 或放在含撇号的双引号值内部（如 `api_key = "sk-real's-secret"`）——
// 仅匹配单个引号对或 token 会把这些尾部片段遗漏。
// 键名覆盖 api_key/access_key/private_key/token/secret/passwd/credential/auth 及大小写变体
// 捕获组 1 收进键名前后的可选引号（如 JSON 的 "apiKey"），否则闭合引号被 \w*["']? 消费却不在 $1 中而丢失
// 捕获组 2 保留分隔符（= 或 :），替换时不得吞掉，否则输出缺等号
const SENSITIVE_MESSAGE_PATTERN =
  /((?:["']?(?:api|access|private)[_-]?key|token|secret|password|passwd|credential|auth)\w*["']?)(\s*[:=]\s*)("""[\s\S]*?"""|'''[\s\S]*?'''|[^\r\n]*)/gi;

/** 脱敏解析器错误消息中内嵌的敏感 key=value / "key": value / Bearer token 片段 */
export function redactSecretsInMessage(message: string): string {
  // Bearer 必须先于 key=value 一轮处理，否则 "Authorization:" 会把字面 "Bearer"
  // 当作其 "值" 消费，真实 token 反而保留下来
  return message.replace(BEARER_TOKEN_PATTERN, 'Bearer <redacted>').replace(SENSITIVE_MESSAGE_PATTERN, '$1$2"<redacted>"');
}
