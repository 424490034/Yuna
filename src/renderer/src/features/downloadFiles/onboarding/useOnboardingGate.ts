import { useCallback, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import {
  isOnboardingSatisfied,
  readOnboardingRecord,
  saveOnboardingRecord,
} from './storage';
import { DISCLAIMER_VERSION } from './types';
import type {
  OnboardingAction,
  OnboardingRecord,
  OnboardingStep,
} from './types';
import type { AppLocale } from '../i18n/types';

/** 引导门禁选项 */
interface UseOnboardingGateOptions {
  /** 拒绝后关闭下载中心 */
  onDecline: () => void;
  /** 保存成功后由独立窗口接管，存在时不再在窗口内放行 */
  onAccepted?: (record: OnboardingRecord) => void;
}

/** 引导门禁返回值 */
interface UseOnboardingGateResult {
  /** 是否已完成引导 */
  done: boolean;
  /** 当前步骤 */
  step: OnboardingStep;
  /** 当前草稿语言 */
  locale: AppLocale;
  /** 当前操作状态 */
  action: OnboardingAction;
  /** 上一步是否保存失败 */
  failed: boolean;
  /** 进入语言步骤 */
  continueToLanguage: () => void;
  /** 返回免责声明步骤 */
  backToDisclaimer: () => void;
  /** 切换语言 */
  changeLocale: (locale: AppLocale) => void;
  /** 提交同意 */
  accept: () => void;
  /** 拒绝并关闭下载中心 */
  decline: () => void;
}

/**
 * 下载中心引导门禁状态机
 * @param options 门禁选项
 * @returns 门禁状态与操作
 */
export const useOnboardingGate = (
  options: UseOnboardingGateOptions,
): UseOnboardingGateResult => {
  // 国际化上下文
  const { locale, setLocale } = useI18n();
  // 是否已完成引导
  const [done, setDone] = useState(() =>
    isOnboardingSatisfied(readOnboardingRecord()),
  );
  // 当前步骤
  const [step, setStep] = useState<OnboardingStep>('disclaimer');
  // 草稿语言
  const [draftLocale, setDraftLocale] = useState<AppLocale>(locale);
  // 当前操作状态
  const [action, setAction] = useState<OnboardingAction>(null);
  // 是否保存失败
  const [failed, setFailed] = useState(false);
  // 防重复提交锁
  const busyRef = useRef(false);
  // 拒绝回调引用
  const declineRef = useRef(options.onDecline);
  declineRef.current = options.onDecline;
  // 成功回调引用
  const acceptedRef = useRef(options.onAccepted);
  acceptedRef.current = options.onAccepted;

  // 进入语言步骤
  const continueToLanguage = useCallback(() => {
    if (busyRef.current) {
      return;
    }
    setFailed(false);
    setStep('language');
  }, []);

  // 返回免责声明步骤
  const backToDisclaimer = useCallback(() => {
    if (busyRef.current) {
      return;
    }
    setFailed(false);
    setStep('disclaimer');
  }, []);

  // 切换语言并复用国际化持久化
  const changeLocale = useCallback(
    (nextLocale: AppLocale) => {
      if (busyRef.current) {
        return;
      }
      setFailed(false);
      setDraftLocale(nextLocale);
      setLocale(nextLocale);
    },
    [setLocale],
  );

  // 保存确认记录并放行
  const accept = useCallback(async (): Promise<void> => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    setAction('accept');
    setFailed(false);
    await Promise.resolve();
    try {
      const record: OnboardingRecord = {
        version: DISCLAIMER_VERSION,
        acceptedAt: new Date().toISOString(),
        locale: draftLocale,
      };
      saveOnboardingRecord(record);
      if (acceptedRef.current) {
        acceptedRef.current(record);
      } else {
        setDone(true);
      }
    } catch {
      setFailed(true);
    } finally {
      busyRef.current = false;
      setAction(null);
    }
  }, [draftLocale]);

  // 拒绝并关闭下载中心
  const decline = useCallback(async (): Promise<void> => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    setAction('decline');
    await Promise.resolve();
    busyRef.current = false;
    setAction(null);
    declineRef.current();
  }, []);

  return {
    done,
    step,
    locale: draftLocale,
    action,
    failed,
    continueToLanguage,
    backToDisclaimer,
    changeLocale,
    accept,
    decline,
  };
};
