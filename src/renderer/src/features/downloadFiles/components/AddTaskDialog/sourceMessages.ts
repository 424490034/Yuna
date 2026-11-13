import type {
  SourceCorrectionAction,
  SourceReason,
} from '../../../../../../shared/schemas/download-source';

/** 下载源诊断原因文案 */
export const SOURCE_REASON_MESSAGES: Readonly<Record<SourceReason, string>> = {
  missingScheme: '缺少协议前缀',
  invalidHost: '主机名无效',
  invalidPort: '端口号无效',
  controlCharacter: '包含控制字符',
  invalidUnicode: '包含无效的 Unicode 字符',
  ambiguousBackslash: '反斜杠可能改变下载目标',
  invalidPercentEncoding: '包含非法的百分号转义',
  credentialsInUrl: '链接中包含账号或密码',
  unsupportedProtocol: '不支持的下载协议',
  urlTooLong: '链接长度超出上限',
  tooManySources: '链接数量或总长度超出上限',
  ambiguousStructure: '链接结构存在歧义',
  unescapedCharacter: '包含未转义的特殊字符',
  invalidMagnet: '磁力链接无效或缺少 v1 信息',
  unsupportedInput: '无法按行解析的输入',
};

/** 修正动作文案 */
export const SOURCE_CORRECTION_LABELS: Readonly<
  Record<SourceCorrectionAction, string>
> = {
  useCanonicalUrl: '使用规范链接',
  usePathSeparators: '将反斜杠改为路径分隔符',
  encodeLiteralCharacters: '转义特殊字符',
};
