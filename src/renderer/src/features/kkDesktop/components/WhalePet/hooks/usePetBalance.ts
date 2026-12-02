/**
 * usePetBalance — 右键「查看余额」的六档播报（本地用量优先 + 外部服务商额度可选）。
 *
 * 数据来源：
 * - 本地用量：调用既有用量报表接口（主进程构建后经 pet 事件桥推送），本 hook 订阅并缓存最新一份；
 *   口径见 petBalanceModel.pickBalanceUsage（无额度设置字段，以近 7 日日均 × 2 作为预算）。
 * - 外部服务商：settings.pricing 登记过服务商时，从设置快照的 OAuth 额度摘要读取剩余额度；
 *   未登记/未查到只补一句说明，不展示 0、不报错。
 * 播报：按档位夹取 events.balance 素材池播单次动画 + 定向气泡；睡觉中/锁占用/实例关闭余额展示时跳过。
 */
import { useCallback, useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import { usePetDesktopUsageReport } from '../../../../../apis/ai/petDesktop';
import { postSettingsRpc } from '../../../../ai/yunaPanel/modelBridgeRpc';
import { DEFAULT_ANIMATIONS } from '../consts/animationConfig';
import { PET_BALANCE_REFRESH_EVENT, type PetRefreshDetail } from '../petMenuModel';
import { pickProviderQuota, resolveBalancePool, resolveProviderCandidates } from './petBalanceModel';
import {
  buildNoLocalUsageBubble,
  buildNoReportBubble,
  planLocalUsageAnnounce,
  planProviderQuotaAnnounce,
  type BalanceAnnouncePlan,
  type BalanceReportInput,
} from './petBalanceSources';
import type { UsageReportPayload } from './useIdeWorkEvents';

/** 用量报表推送等待上限（毫秒；超时回落已缓存报表） */
const REPORT_WAIT_MS = 1200;

/** hook 入参 */
export interface UsePetBalanceOptions {
  /** 播报归属实例 id */
  petId: string;
  /** 设置快照（服务商登记与费用开关来源） */
  settings: PetSettings;
  /** 设置引用（事件回调内读最新值，免闭包依赖） */
  settingsRef: MutableRefObject<PetSettings>;
  /** 单次演出动画出口 */
  playSpecial: (name: string) => void;
  /** 定向气泡出口 */
  say: (petId: string, text: string) => void;
  /** 当前阶段引用（sleep 前缀视为睡觉中） */
  phaseRef?: MutableRefObject<string>;
  /** 第三方占用锁判定（缺省视为未占用） */
  isLocked?: () => boolean;
}

/** hook 控制器 */
export type PetBalanceController = {
  /** 手动刷新一次余额（右键菜单事件外供测试/调试直调） */
  refresh: () => Promise<void>;
};

/** 跳过判定：睡觉中或第三方锁占用时不出声 */
const shouldSkipBalance = (options: UsePetBalanceOptions): boolean =>
  (options.phaseRef?.current ?? 'idle').startsWith('sleep') ||
  (options.isLocked ? options.isLocked() : false);

/** 余额播报（本地用量优先 + 外部服务商额度可选） */
export const usePetBalance = (options: UsePetBalanceOptions): PetBalanceController => {
  /** 最新入参引用（事件回调读取免依赖抖动） */
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** 用量报表请求（主进程构建并推送） */
  const [, fetchUsageReport] = usePetDesktopUsageReport();
  /** 请求函数引用（事件回调内调用） */
  const fetchReportRef = useRef(fetchUsageReport);
  fetchReportRef.current = fetchUsageReport;
  /** 最新用量报表（pet 事件桥 usage-report 推送） */
  const latestReportRef = useRef<UsageReportPayload | null>(null);
  /** 报表序号（判定本次刷新是否已收到新推送） */
  const reportSeqRef = useRef(0);
  /** 等待下一份报表的结算回调 */
  const pendingReportRef = useRef<((report: UsageReportPayload | null) => void) | null>(null);
  /** 挂载标记（卸载后在途刷新结果直接丢弃） */
  const mountedRef = useRef(true);
  /** 刷新进行中标记（防连点重复播报） */
  const busyRef = useRef(false);

  /** 挂载态维护 */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** 订阅用量报表推送（主进程构建完成后经 pet 事件通道下发） */
  useEffect(() => {
    const unsubscribe = window.electron?.pet?.onEvent((payload: unknown) => {
      const event = payload as { type?: string } | null;
      if (!event || event.type !== 'usage-report') {
        return;
      }
      latestReportRef.current = payload as UsageReportPayload;
      reportSeqRef.current += 1;
      const pending = pendingReportRef.current;
      pendingReportRef.current = null;
      pending?.(payload as UsageReportPayload);
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  /** 等待本次刷新对应的报表推送（超时回落最新缓存，避免永久挂起） */
  const waitForReport = useCallback((): Promise<UsageReportPayload | null> => {
    /** 本次请求前的报表序号 */
    const seqBefore = reportSeqRef.current;
    return fetchReportRef
      .current()
      .catch(() => undefined)
      .then(
        () =>
          new Promise<UsageReportPayload | null>((resolve) => {
            // info 推送已在请求期间到达（序号递增）时直接取最新，无需等待
            if (reportSeqRef.current !== seqBefore && latestReportRef.current) {
              resolve(latestReportRef.current);
              return;
            }
            /** 超时定时器（超时回落缓存报表，未收到过则为 null） */
            const timer = setTimeout(() => {
              pendingReportRef.current = null;
              resolve(latestReportRef.current);
            }, REPORT_WAIT_MS);
            pendingReportRef.current = (report) => {
              clearTimeout(timer);
              resolve(report ?? latestReportRef.current);
            };
          }),
      );
  }, []);

  /** 执行播报计划：档位素材夹取 + 气泡等级联出口 */
  const playPlan = useCallback((plan: BalanceAnnouncePlan): void => {
    const current = optionsRef.current;
    /** 档位素材（素材不足时同一素材重复取用；空池不播动画） */
    const animation = resolveBalancePool(DEFAULT_ANIMATIONS.events.balance, plan.tier);
    if (animation) {
      current.playSpecial(animation);
    }
    current.say(current.petId, plan.bubble);
  }, []);

  /** 刷新并播报余额 */
  const refresh = useCallback(async (): Promise<void> => {
    if (busyRef.current) {
      return;
    }
    // info 睡觉中/锁占用不出声（用户入口也不打断睡眠）
    if (shouldSkipBalance(optionsRef.current)) {
      return;
    }
    const settings = optionsRef.current.settingsRef.current;
    /** 目标实例配置（缺省按全局开启） */
    const instance = settings.pets.find((pet) => pet.id === optionsRef.current.petId);
    if (instance && instance.balanceEnabled === false) {
      return;
    }
    /** 已登记服务商（价目表出现过的 provider） */
    const candidates = resolveProviderCandidates(settings.pricing ?? []);
    busyRef.current = true;
    try {
      if (candidates.length > 0) {
        // info 服务商额度优先：剩余额度越接近最低可用阈值，档位越靠后（告急）
        const response = await postSettingsRpc({ action: 'get' }).catch(() => null);
        const quota = response?.ok
          ? pickProviderQuota(response.settings, candidates[0].providerId)
          : null;
        if (quota) {
          if (mountedRef.current) {
            playPlan(planProviderQuotaAnnounce(quota));
          }
          return;
        }
      }
      /** 说明行（外部服务商未登记/未查到时的兜底提示） */
      const notes =
        candidates.length === 0
          ? ['（还没登记服务商额度，按本地用量估算）']
          : ['（这次没查到服务商额度，先按本地用量看看）'];
      /** 最新用量报表（本次刷新触发构建） */
      const report = await waitForReport();
      if (!mountedRef.current) {
        return;
      }
      if (!report) {
        optionsRef.current.say(optionsRef.current.petId, buildNoReportBubble(notes));
        return;
      }
      /** 本地用量计划（费用关闭时按 token 口径） */
      const plan = planLocalUsageAnnounce({
        report: report as BalanceReportInput,
        costEnabled: settings.costEnabled !== false,
        notes,
      });
      if (!plan) {
        optionsRef.current.say(optionsRef.current.petId, buildNoLocalUsageBubble(notes));
        return;
      }
      playPlan(plan);
    } finally {
      busyRef.current = false;
    }
  }, [playPlan, waitForReport]);

  /** 刷新引用（事件监听闭包读取最新实现） */
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  /** 订阅右键「查看余额」事件（定向到本实例） */
  useEffect(() => {
    const handleRefresh = (event: Event): void => {
      const detail = (event as CustomEvent<PetRefreshDetail>).detail;
      // info 多实例路由：负载带 petId 时只响应本实例
      if (detail?.petId && detail.petId !== optionsRef.current.petId) {
        return;
      }
      void refreshRef.current();
    };
    window.addEventListener(PET_BALANCE_REFRESH_EVENT, handleRefresh);
    return () => {
      window.removeEventListener(PET_BALANCE_REFRESH_EVENT, handleRefresh);
      // info 卸载清理等待中的报表结算，避免挂起 Promise 持有旧实例闭包
      pendingReportRef.current = null;
    };
  }, []);

  return { refresh };
};
