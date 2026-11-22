import { messagesZhCN } from '../src/renderer/src/features/downloadFiles/i18n/messages.zh-CN';
import { validateHardcodedText } from './lib/i18nCheck/hardcoded';
import { validateResources } from './lib/i18nCheck/resources';
import { validateWebI18n } from './lib/i18nCheck/web';

/**
 * 运行资源完整性、伪语言、硬编码与 Web 文案检查
 * @returns 错误列表
 */
const run = (): string[] => [
  ...validateResources(),
  ...validateHardcodedText(),
  ...validateWebI18n(),
];

try {
  const errors = run();
  if (errors.length > 0) {
    for (const error of errors) {
      console.error(error);
    }
    process.exitCode = 1;
  } else {
    console.log(`i18n 检查通过：${Object.keys(messagesZhCN).length} 个文案键`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
