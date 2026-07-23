export const SystemProviderIds = {
  openrouter: 'openrouter',
  grok: 'grok',
} as const

export function isAnthropicProvider(provider: { id: string }): boolean {
  return provider.id === 'anthropic'
}

export function isGeminiProvider(provider: { id: string }): boolean {
  return provider.id === 'google' || provider.id === 'gemini'
}

export function isOpenAIProvider(provider: { id: string }): boolean {
  return provider.id === 'openai'
}

export function isAwsBedrockProvider(provider: { id: string }): boolean {
  return provider.id === 'bedrock'
}