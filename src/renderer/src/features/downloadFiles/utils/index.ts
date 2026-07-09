import { camelCase, isEmpty, isFunction, kebabCase } from 'lodash';

// 定义基础类型
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StringKeyObject = Record<string, any>;
type CaseConverter = (key: string) => string;

// 处理合并任务结果
export const mergeTaskResult = <T = unknown>(response: T[][] = []): T[] => {
  return response.flat();
};

// 分离配置类型
type SeparatedConfig<T extends StringKeyObject> = {
  user: Partial<T>;
  system: Partial<T>;
  others: Partial<T>;
};

export const separateConfig = <T extends StringKeyObject>(
  options: T,
  userKeys: string[],
  systemKeys: string[],
): SeparatedConfig<T> => {
  const user: Partial<T> = {};
  const system: Partial<T> = {};
  const others: Partial<T> = {};

  for (const [k, v] of Object.entries(options)) {
    if (userKeys.includes(k)) {
      user[k as keyof T] = v;
    } else if (systemKeys.includes(k)) {
      system[k as keyof T] = v;
    } else {
      others[k as keyof T] = v;
    }
  }

  return { user, system, others };
};

// 过滤 undefined 值
export const compactUndefined = <T>(arr: (T | undefined)[] = []): T[] => {
  return arr.filter((item): item is T => item !== undefined);
};

// 格式化选项给引擎
export const formatOptionsForEngine = (
  options: StringKeyObject = {},
): Record<string, string> => {
  const result: Record<string, string> = {};

  Object.entries(options).forEach(([key, value]) => {
    const kebabKey = kebabCase(key);
    if (Array.isArray(value)) {
      result[kebabKey] = value.join('\n');
    } else {
      result[kebabKey] = String(value);
    }
  });

  return result;
};

// 键名转换类型
export const changeKeysToCamelCase = <T extends StringKeyObject>(
  obj: T,
): StringKeyObject => {
  return changeKeysCase(obj, camelCase as CaseConverter);
};

export const changeKeysToKebabCase = <T extends StringKeyObject>(
  obj: T,
): StringKeyObject => {
  return changeKeysCase(obj, kebabCase as CaseConverter);
};

export const changeKeysCase = <T extends StringKeyObject>(
  obj: T,
  caseConverter: CaseConverter,
): StringKeyObject => {
  const result: StringKeyObject = {};

  if (isEmpty(obj) || !isFunction(caseConverter)) {
    return result;
  }

  Object.entries(obj).forEach(([key, value]) => {
    const convertedKey = caseConverter(key);
    result[convertedKey] = value;
  });

  return result;
};
