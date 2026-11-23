import type {
  DownloadPluginOperationParamSchema,
  DownloadPluginOperationParamType,
} from '../types';

/** 允许的参数类型 */
const PARAM_TYPES: ReadonlySet<string> = new Set([
  'string',
  'number',
  'integer',
  'boolean',
]);

/** 允许的参数字段约束 */
const PARAM_KEYS: ReadonlySet<string> = new Set([
  'type',
  'title',
  'description',
  'enum',
  'default',
  'minimum',
  'maximum',
  'minLength',
  'maxLength',
]);

/** 判断是否为普通对象 */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取非空字符串 */
export const readString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  if (typeof value !== 'string') {
    throw new Error(`清单字段 ${field} 必须为字符串`);
  }
  if (!value.trim()) {
    throw new Error(`清单字段 ${field} 不能为空`);
  }
  if (value.length > maxLength) {
    throw new Error(`清单字段 ${field} 超过长度限制`);
  }
  if (value.includes('\0')) {
    throw new Error(`清单字段 ${field} 包含非法字符`);
  }
  return value;
};

/** 读取可选字符串 */
const readOptionalString = (
  value: unknown,
  field: string,
  maxLength: number,
): string | undefined =>
  value === undefined ? undefined : readString(value, field, maxLength);

/** 校验取值是否匹配字段类型 */
const matchesType = (
  value: string | number | boolean,
  type: string,
): boolean => {
  if (type === 'string') {
    return typeof value === 'string';
  }
  if (type === 'boolean') {
    return typeof value === 'boolean';
  }
  if (type === 'integer') {
    return typeof value === 'number' && Number.isInteger(value);
  }
  return typeof value === 'number' && Number.isFinite(value);
};

/** 解析枚举值 */
const parseEnum = (
  value: unknown,
  type: string,
  field: string,
): Array<string | number | boolean> => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`清单字段 ${field} 的 enum 必须为非空数组`);
  }
  const seen = new Set<string>();
  return value.map((item) => {
    if (
      typeof item !== 'string' &&
      typeof item !== 'number' &&
      typeof item !== 'boolean'
    ) {
      throw new Error(`清单字段 ${field} 的 enum 取值类型不合法`);
    }
    if (!matchesType(item, type)) {
      throw new Error(`清单字段 ${field} 的 enum 取值与字段类型不匹配`);
    }
    const key = JSON.stringify(item);
    if (seen.has(key)) {
      throw new Error(`清单字段 ${field} 的 enum 取值重复`);
    }
    seen.add(key);
    return item;
  });
};

/** 读取有限数值约束 */
const readNumberConstraint = (
  value: unknown,
  field: string,
): number | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`清单字段 ${field} 必须为有限数值`);
  }
  return value;
};

/** 读取长度约束 */
const readLengthConstraint = (
  value: unknown,
  field: string,
): number | undefined => {
  const result = readNumberConstraint(value, field);
  if (result === undefined) {
    return undefined;
  }
  if (!Number.isInteger(result) || result < 0) {
    throw new Error(`清单字段 ${field} 必须为非负整数`);
  }
  return result;
};

/**
 * 解析单个参数字段
 * @param value 字段约束
 * @param field 字段路径
 * @returns 参数字段
 */
export const parseParamField = (
  value: unknown,
  field: string,
): DownloadPluginOperationParamSchema => {
  if (!isRecord(value)) {
    throw new Error(`清单字段 ${field} 必须为对象`);
  }
  Object.keys(value).forEach((key) => {
    if (!PARAM_KEYS.has(key)) {
      throw new Error(`清单字段 ${field} 包含未知字段：${key}`);
    }
  });
  if (typeof value.type !== 'string' || !PARAM_TYPES.has(value.type)) {
    throw new Error(`清单字段 ${field}.type 不受支持`);
  }
  const type = value.type as DownloadPluginOperationParamType;
  const schema: DownloadPluginOperationParamSchema = { type };
  const title = readOptionalString(value.title, `${field}.title`, 80);
  if (title !== undefined) {
    schema.title = title;
  }
  const description = readOptionalString(
    value.description,
    `${field}.description`,
    500,
  );
  if (description !== undefined) {
    schema.description = description;
  }
  if (value.enum !== undefined) {
    schema.enum = parseEnum(value.enum, type, `${field}.enum`);
  }
  if (value.default !== undefined) {
    if (
      (typeof value.default !== 'string' &&
        typeof value.default !== 'number' &&
        typeof value.default !== 'boolean') ||
      !matchesType(value.default, type)
    ) {
      throw new Error(`清单字段 ${field}.default 与字段类型不匹配`);
    }
    if (
      schema.enum &&
      !schema.enum.some(
        (item) => JSON.stringify(item) === JSON.stringify(value.default),
      )
    ) {
      throw new Error(`清单字段 ${field}.default 不在枚举范围内`);
    }
    schema.default = value.default;
  }
  if (value.minimum !== undefined || value.maximum !== undefined) {
    if (type !== 'number' && type !== 'integer') {
      throw new Error(`清单字段 ${field} 仅数值类型支持取值范围`);
    }
    schema.minimum = readNumberConstraint(value.minimum, `${field}.minimum`);
    schema.maximum = readNumberConstraint(value.maximum, `${field}.maximum`);
  }
  if (value.minLength !== undefined || value.maxLength !== undefined) {
    if (type !== 'string') {
      throw new Error(`清单字段 ${field} 仅字符串类型支持长度约束`);
    }
    schema.minLength = readLengthConstraint(
      value.minLength,
      `${field}.minLength`,
    );
    schema.maxLength = readLengthConstraint(
      value.maxLength,
      `${field}.maxLength`,
    );
  }
  if (
    schema.minimum !== undefined &&
    schema.maximum !== undefined &&
    schema.minimum > schema.maximum
  ) {
    throw new Error(`清单字段 ${field} 的数值范围无效`);
  }
  if (
    schema.minLength !== undefined &&
    schema.maxLength !== undefined &&
    schema.minLength > schema.maxLength
  ) {
    throw new Error(`清单字段 ${field} 的长度范围无效`);
  }
  return schema;
};
