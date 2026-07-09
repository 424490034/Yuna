/**
 * aiCore 内部通用类型定义
 * 跨子模块共享的工具类型，用于类型级编程
 */

/**
 * 提取对象类型中的字符串键
 *
 * @example
 * StringKeys<{ foo: 1; 0: 2 }> = 'foo'
 * StringKeys<{ name: string; age: number }> = 'name' | 'age'
 */
export type StringKeys<T> = Extract<keyof T, string>

/**
 * 将类型包装为 Promise 或保持原始值
 * 用于表示可能异步的值
 *
 * @example
 * PromiseOrValue<string> = string | Promise<string>
 */
export type PromiseOrValue<T> = T | Promise<T>

/**
 * 深层递归 Partial
 * 将对象类型的所有属性（包括嵌套属性）设置为可选
 *
 * @example
 * DeepPartial<{ a: { b: number; c: string }; d: boolean }>
 * // => { a?: { b?: number; c?: string }; d?: boolean }
 */
export type DeepPartial<T> = T extends object
  ? {
      [P in keyof T]?: DeepPartial<T[P]>
    }
  : T

/**
 * 非空数组类型
 * 确保数组至少包含一个元素
 *
 * @example
 * NonEmptyArray<number> = [number, ...number[]]
 */
export type NonEmptyArray<T> = [T, ...T[]]

/**
 * 普通 JSON 对象类型
 * 用于约束 Record 类型参数
 */
export type PlainObject = Record<string, unknown>

/**
 * 将联合类型转换为交叉类型
 *
 * @example
 * UnionToIntersection<{ a: string } | { b: number }> = { a: string } & { b: number }
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type UnionToIntersection<U> = (U extends any ? (x: U) => void : never) extends (x: infer I) => void ? I : never
