import type { MediaSegmentEngine } from './mediaSegmentEngine';

/** 分片引擎工厂 */
let engineFactory: (() => MediaSegmentEngine | null) | null = null;

/**
 * 注册分片引擎工厂
 * @param factory 工厂函数
 */
export const registerMediaSegmentEngineFactory = (
  factory: () => MediaSegmentEngine | null,
): void => {
  engineFactory = factory;
};

/**
 * 读取当前分片引擎
 * @returns 分片引擎，未注册时返回 null
 */
export const getMediaSegmentEngine = (): MediaSegmentEngine | null =>
  engineFactory ? engineFactory() : null;
