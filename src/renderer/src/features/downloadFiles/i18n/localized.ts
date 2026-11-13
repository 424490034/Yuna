import { t } from './createTranslate';

/** 已包装对象缓存，避免重复创建代理 */
const proxyCache = new WeakMap<object, object>();

/**
 * 判断是否 React 元素，避免代理破坏元素身份
 * @param value 值
 * @returns 是否 React 元素
 */
const isReactElement = (value: object): boolean =>
  Object.prototype.hasOwnProperty.call(value, '$$typeof');

/**
 * 递归包装数据对象，读取字符串时按当前语言翻译
 * @param value 原始值
 * @returns 本地化代理
 */
const wrapValue = <T>(value: T): T => {
  if (typeof value === 'string') {
    return t(value) as T;
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  if (isReactElement(value as object)) {
    return value;
  }
  const cached = proxyCache.get(value as object);
  if (cached) {
    return cached as T;
  }
  const proxy = new Proxy(value as object, {
    get(target, property, receiver) {
      const raw = Reflect.get(target, property, receiver);
      if (typeof raw === 'string') {
        return t(raw);
      }
      if (raw && typeof raw === 'object' && !isReactElement(raw)) {
        return wrapValue(raw);
      }
      return raw;
    },
  });
  proxyCache.set(value as object, proxy);
  return proxy as T;
};

/**
 * 创建按当前语言读取的只读数据对象
 * @param value 原始数据
 * @returns 本地化数据
 */
export const localized = <T>(value: T): T => wrapValue(value);
