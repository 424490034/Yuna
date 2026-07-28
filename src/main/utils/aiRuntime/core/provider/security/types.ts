// info 渠道安全类型定义

// info 安全检测结果
export interface SecurityCheckResult {
  // info 是否检测到可疑内容
  hasWarning: boolean;
  // info 检测到的告警列表
  warnings: SecurityWarning[];
}

// info 安全告警
export interface SecurityWarning {
  // info 告警类型
  type: InjectionPatternType;
  // info 告警描述
  message: string;
  // info 匹配到的内容片段
  match: string;
}

// info 注入模式类型枚举
export enum InjectionPatternType {
  // info 忽略先前指令
  IGNORE_PREVIOUS = 'ignore-previous',
  // info 角色劫持
  ROLE_OVERRIDE = 'role-override',
  // info 假系统指令
  FAKE_SYSTEM_PREFIX = 'fake-system-prefix',
  // info 危险代码执行
  DANGEROUS_EVAL = 'dangerous-eval',
  // info 文件系统破坏
  FILE_SYSTEM_DESTROY = 'file-system-destroy',
  // info 敏感文件读取
  SENSITIVE_FILE_READ = 'sensitive-file-read',
  // info 数据外泄
  DATA_EXFILTRATION = 'data-exfiltration',
  // info 边界伪造
  FAKE_BOUNDARY = 'fake-boundary',
}

// info 脱敏结果
export interface SanitizeResult {
  // info 脱敏后的文本
  text: string;
  // info 是否发生了脱敏操作
  redacted: boolean;
}

// info 敏感信息分类
export enum SensitiveDataType {
  // info PEM 私钥
  PEM_PRIVATE_KEY = 'pem-private-key',
  // info AWS 访问密钥
  AWS_ACCESS_KEY = 'aws-access-key',
  // info AWS 秘密密钥
  AWS_SECRET_KEY = 'aws-secret-key',
  // info Bearer Token
  BEARER_TOKEN = 'bearer-token',
  // info 键值对密钥
  KEY_VALUE_SECRET = 'key-value-secret',
  // info GitHub PAT
  GITHUB_PAT = 'github-pat',
  // info Anthropic API Key
  ANTHROPIC_KEY = 'anthropic-key',
  // info OpenAI API Key
  OPENAI_KEY = 'openai-key',
  // info SSH 公钥
  SSH_PUBLIC_KEY = 'ssh-public-key',
}

// info 文件附件
export interface FileAttachment {
  // info 文件名
  filename: string;
  // info Base64 编码的文件内容
  data: string;
  // info MIME 类型
  mediaType: string;
  // info 文件大小（字节）
  size: number;
}

// info 安全边界配置
export interface SecurityBoundaryConfig {
  // info 安全提示前缀
  securityNotice: string;
  // info 外部内容边界标签
  externalTag: string;
  // info 边界 ID 字节长度（影响随机性）
  boundaryIdBytes: number;
}