/**
 * credentialPinStore — 会话钉账户持久化存储进程级单例（独立 electron-store 文件）。
 *
 * 背景：主进程产物按 chunk 切分，引用同一模块的代码可能被复制进多个 chunk，
 * 各 chunk 内直接 `new Store({ name: 'ide-yuna-credential-pin' })` 会形成多个
 * 带独立内存缓存的实例，钉住写入方与读取方跨实例互不可见。
 *
 * 解法：实例挂载 globalThis（同一进程内跨 chunk 唯一的全局对象），
 * 所有消费方经 getIdeCredentialPinStore() 取同一实例。
 */

import Store from 'electron-store';

/** globalThis 挂载键（跨 chunk 打包场景下定位共享实例） */
export const IDE_CREDENTIAL_PIN_GLOBAL_KEY = '__yuna_ide_credential_pin_store__';

/** globalThis 容器形状（避免宽松索引访问） */
interface CredentialPinGlobalContainer {
  [IDE_CREDENTIAL_PIN_GLOBAL_KEY]?: Store<Record<string, unknown>>;
}

/**
 * 获取会话钉账户 electron-store 进程级单例（独立文件 ide-yuna-credential-pin）。
 * 首次调用创建并挂载 globalThis，后续调用（含其他 chunk 内的模块副本）复用同一实例。
 */
export function getIdeCredentialPinStore(): Store<Record<string, unknown>> {
  const container = globalThis as unknown as CredentialPinGlobalContainer;
  if (!container[IDE_CREDENTIAL_PIN_GLOBAL_KEY]) {
    container[IDE_CREDENTIAL_PIN_GLOBAL_KEY] = new Store<Record<string, unknown>>({
      name: 'ide-yuna-credential-pin',
    });
  }
  return container[IDE_CREDENTIAL_PIN_GLOBAL_KEY];
}
