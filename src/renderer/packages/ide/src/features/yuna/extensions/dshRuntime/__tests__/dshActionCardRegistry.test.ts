/** action-card Body registry 的插件 locale 绑定回归。 */
import {
  bindDshActionCardLocaleTranslator,
  translateDshActionCardBody,
  type DshActionCardRegisteredBody,
  type DshActionCardRegistryLike,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshActionCardRegistry';

it('官方 actionCards registry 经宿主包装后按贡献插件 namespace 翻译 Body', () => {
  let body: DshActionCardRegisteredBody | undefined;
  const snapshot = () => new Map(body ? [['demo', body]] : []);
  const raw: DshActionCardRegistryLike = {
    source: { getSnapshot: snapshot, subscribe: () => () => undefined },
    register(descriptor) {
      body = { locale: descriptor.locale, render: (_props, t) => t('title') };
      return () => { body = undefined; };
    },
  };
  const bound = bindDshActionCardLocaleTranslator(raw, (locale, key) => `${locale}:${key}`);
  const dispose = bound.register({
    action: 'demo', locale: 'demoPlugin', Body: () => null,
  });
  expect(translateDshActionCardBody(body!, key => `host:${key}`)('title')).toBe('demoPlugin:title');
  dispose();
});
