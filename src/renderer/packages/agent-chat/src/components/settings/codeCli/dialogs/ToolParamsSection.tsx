// info 工具参数表单区块（按工具渲染可视化字段；foreign 模式锁定编辑）
import { Alert } from 'antd';
import { useI18n } from '../../../../i18n';
import { ToolFields } from './toolFields';
import { FieldLabel, ForeignAlertWrap, FormSection, LockedFields } from './configEdit.styles';

// info 工具参数表单区块接口
interface ToolParamsSectionProps {
  // info 当前 CLI 工具
  cliTool: string;
  // info 工具参数配置对象
  config: Record<string, unknown>;
  // info 变更回调（替换 config 对象）
  onChange: (next: Record<string, unknown>) => void;
  // info foreign 模式：锁定工具参数编辑
  foreignLocked: boolean;
}

// info 工具参数表单区块（foreign 模式锁定，raw 编辑不受影响）
export function ToolParamsSection({
  cliTool,
  config,
  onChange,
  foreignLocked,
}: ToolParamsSectionProps) {
  // info i18n 翻译函数
  const { t } = useI18n();

  return (
    <FormSection>
      <FieldLabel>{t('settings.codeCli.dialog.toolParamsLabel')}</FieldLabel>
      {foreignLocked && (
        <ForeignAlertWrap>
          <Alert
            type="warning"
            showIcon
            message={t('settings.codeCli.dialog.foreignLockedAlert')}
          />
        </ForeignAlertWrap>
      )}
      {foreignLocked ? (
        // info 锁定态：禁用原生控件并阻断 antd 非原生控件交互
        <LockedFields aria-disabled="true">
          <ToolFields cliTool={cliTool} config={config} onChange={onChange} />
        </LockedFields>
      ) : (
        <ToolFields cliTool={cliTool} config={config} onChange={onChange} />
      )}
    </FormSection>
  );
}
