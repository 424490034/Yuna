/**
 * 自动审批盾牌数据下发 context：面板层单点订阅线程审查记录，
 * 工具卡经 context 消费，避免每卡重复订阅。
 */
import { createContext } from 'react';
import type { AutoReviewBadgesState } from '../hooks/useAutoReviewBadges';

/** 空状态常量（无订阅时的缺省） */
const EMPTY: AutoReviewBadgesState = { loading: false, byMessage: new Map() };

/** 盾牌数据 context（缺省空状态） */
export const AutoReviewBadgesContext = createContext<AutoReviewBadgesState>(EMPTY);
