/**
 * 按模式设置弹窗的采样区：自定义开关、字段与内置摘要。
 */
import type { ReactElement } from 'react';
import { Switch } from 'antd';
import type { LocalLlmModeSampling } from '../../../../../../../shared/localLlm/contracts';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { ModeSamplingFields } from './ModeSamplingFields';
import { Hint, SectionDivider, SwitchRow } from './modeDefaultsDialogStyled';

// 采样区属性
interface ModeSamplingSectionProps {
  ownSampling: boolean;
  sampling: LocalLlmModeSampling;
  builtIn: LocalLlmModeSampling;
  disabled: boolean;
  onToggle: (checked: boolean) => void;
  onChange: (patch: Partial<LocalLlmModeSampling>) => void;
}

// 采样设置区
export function ModeSamplingSection(props: ModeSamplingSectionProps): ReactElement {
  const t = useLocalLlmT();
  return (
    <>
      <SectionDivider />
      <SwitchRow>
        <span>{t('llm.自定义采样（不开启时使用该模式内置采样）')}</span>
        <Switch checked={props.ownSampling} disabled={props.disabled} onChange={props.onToggle} />
      </SwitchRow>
      {props.ownSampling ? (
        <ModeSamplingFields value={props.sampling} disabled={props.disabled} onChange={props.onChange} />
      ) : (
        <Hint>
          {t('llm.内置采样：')}
          {Object.entries(props.builtIn)
            .map(([key, value]) => `${key} ${value}`)
            .join(' · ')}
        </Hint>
      )}
    </>
  );
}
