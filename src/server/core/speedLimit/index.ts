export * from './types';
export * from './service';
export * from './patchInput';
export {
  DEFAULT_SPEED_LIMIT_SETTINGS,
  applySpeedLimitPatch,
  normalizeSpeedLimitSettings,
  computeEffectiveLimits,
  isScheduleActive,
  resolveSpeedLimitReason,
} from '../../../main/utils/aria2/speedLimit';
