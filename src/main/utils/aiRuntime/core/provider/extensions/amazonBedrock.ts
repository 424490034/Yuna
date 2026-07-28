// info Amazon Bedrock Provider 扩展
// info 通过 @ai-sdk/amazon-bedrock 创建 provider 实例

import { extensionRegistry } from './ExtensionRegistry';

// info 创建 Amazon Bedrock provider
// info settings 中可传入 region、accessKey、secretKey 等配置
function createAmazonBedrockProvider(settings: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'amazon-bedrock',
    region: settings.region ?? 'us-east-1',
    ...settings,
  };
}

// info 注册 Amazon Bedrock 扩展
extensionRegistry.register({
  name: 'amazon-bedrock',
  aliases: ['bedrock', 'aws-bedrock'] as const,
  create: createAmazonBedrockProvider,
});