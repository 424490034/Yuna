import { localized } from '../../i18n';
import type {
  SourceCorrectionAction,
  SourceReason,
} from '../../../../../../shared/schemas/download-source';

/** 下载源诊断原因文案 */
export const SOURCE_REASON_MESSAGES: Readonly<Record<SourceReason, string>> = localized({
  missingScheme: "Missing scheme prefix",
  invalidHost: "Invalid hostname",
  invalidPort: "Invalid port",
  controlCharacter: "Contains control characters",
  invalidUnicode: "Contains invalid Unicode characters",
  ambiguousBackslash: "A backslash may change the download target",
  invalidPercentEncoding: "Contains an invalid percent escape",
  credentialsInUrl: "The link contains a username or password",
  unsupportedProtocol: "Unsupported download protocol",
  urlTooLong: "Link length exceeds the limit",
  tooManySources: "Too many links or total link length exceeds the limit",
  ambiguousStructure: "Ambiguous link structure",
  unescapedCharacter: "Contains unescaped special characters",
  invalidMagnet: "Invalid magnet link or missing v1 information",
  unsupportedInput: "Input that cannot be parsed line by line",
});

/** 修正动作文案 */
export const SOURCE_CORRECTION_LABELS: Readonly<
  Record<SourceCorrectionAction, string>
> = localized({
  useCanonicalUrl: "Use canonical link",
  usePathSeparators: "Replace backslashes with path separators",
  encodeLiteralCharacters: "Escape special characters",
});
