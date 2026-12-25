/**
 * 按模式设置的加载设置区：自定义开关、预设字段与高级参数展开。
 */
import type { ReactElement } from 'react';
import { Button, Switch } from 'antd';
import type { LocalLlmModelSummary, LocalLlmSnapshot } from '../../../../../../../shared/localLlm/contracts';
import type { LoadPresetFormState } from '../utils/loadPreset';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { LoadPresetFields } from './LoadPresetFields';
import { SwitchRow } from './modeDefaultsDialogStyled';

// 加载区属性
interface ModeLoadSectionProps {
  ownLoad: boolean;
  form: LoadPresetFormState | null;
  model: LocalLlmModelSummary | null;
  snapshot: LocalLlmSnapshot;
  advancedOpen: boolean;
  disabled: boolean;
  onToggle: (checked: boolean) => void;
  onChange: (patch: Partial<LoadPresetFormState>) => void;
  onToggleAdvanced: () => void;
}

// 加载设置区
export function ModeLoadSection(props: ModeLoadSectionProps): ReactElement {
  const t = useLocalLlmT();
  const { model } = props;
  return (
    <>
      <SwitchRow>
        <span>{t('llm.自定义加载设置（不开启时沿用该模型默认加载设置）')}</span>
        <Switch checked={props.ownLoad} disabled={props.disabled || !props.form} onChange={props.onToggle} />
      </SwitchRow>
      {props.ownLoad && props.form ? (
        <>
          <LoadPresetFields
            form={props.form}
            capabilities={props.snapshot.capabilities}
            loraFiles={model?.resources.loraFiles ?? []}
            hasMmproj={Boolean(model?.resources.mmprojFile)}
            hasDraft={Boolean(model?.resources.draftFile)}
            advancedOpen={props.advancedOpen}
            onChange={props.onChange}
          />
          <Button type="link" size="small" onClick={props.onToggleAdvanced}>
            {props.advancedOpen ? t('llm.收起高级参数') : t('llm.展开高级参数')}
          </Button>
        </>
      ) : null}
    </>
  );
}
