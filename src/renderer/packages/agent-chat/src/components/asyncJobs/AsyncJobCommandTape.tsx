/** AsyncJobCommandTape — 后台 shell 命令按程序分解的步骤列表与当前/最后步骤。 */

import { useMemo } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { TFunction } from '../../i18n';
import type { AsyncJobCommand, AsyncJobStepKind } from '../../types/asyncJobTypes';

/** 组件属性 */
export interface AsyncJobCommandTapeProps {
  /** 程序步骤列表（按出现顺序） */
  commands: readonly AsyncJobCommand[];
  /** 当前/最后步骤文案 */
  step?: string;
  /** 步骤语义 */
  stepKind?: AsyncJobStepKind;
}

/**
 * 渲染单个步骤的耗时文案：仅结算后可归因时给出秒数。
 * @param command 步骤
 * @returns 耗时文案；不可归因时为空串
 */
function formatDuration(command: AsyncJobCommand): string {
  if (command.t0 === undefined || command.t1 === undefined) {
    return '';
  }
  const seconds = Math.max(0, command.t1 - command.t0) / 1000;
  return `${seconds.toFixed(1)}s`;
}

/**
 * 渲染步骤语义前缀文案。
 * @param t 翻译函数
 * @param kind 步骤语义
 * @returns 前缀文案
 */
function stepPrefix(t: TFunction, kind: AsyncJobStepKind | undefined): string {
  if (kind === 'current') {
    return t('agent.asyncJobs.stepCurrent');
  }
  if (kind === 'entry') {
    return t('agent.asyncJobs.stepEntry');
  }
  return t('agent.asyncJobs.stepLast');
}

/** 后台命令步骤列表 */
export function AsyncJobCommandTape({ commands, step, stepKind }: AsyncJobCommandTapeProps) {
  const { t } = useI18n();
  /** 前缀文案随语义与语言变化 */
  const prefix = useMemo(() => stepPrefix(t, stepKind), [t, stepKind]);
  if (commands.length === 0) {
    return null;
  }
  return (
    <div className="ref-async-job-tape">
      {step ? (
        <div className="ref-async-job-step">
          <span className="ref-async-job-step-label">{prefix}</span>
          <span className="ref-async-job-step-text" title={step}>
            {step}
          </span>
        </div>
      ) : null}
      <ol className="ref-async-job-cmds">
        {commands.map((command, index) => {
          const duration = formatDuration(command);
          const classes = `ref-async-job-cmd is-${command.state}${command.slow ? ' is-slow' : ''}`;
          return (
            <li key={`${index}:${command.label}`} className={classes} data-state={command.state}>
              <span className="ref-async-job-cmd-dot" aria-hidden="true" />
              <span className="ref-async-job-cmd-name" title={command.label}>
                {command.name ?? command.label}
              </span>
              {command.slow ? (
                <span className="ref-async-job-cmd-slow">{t('agent.asyncJobs.slowBadge')}</span>
              ) : null}
              {duration ? <span className="ref-async-job-cmd-dur">{duration}</span> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default AsyncJobCommandTape;
