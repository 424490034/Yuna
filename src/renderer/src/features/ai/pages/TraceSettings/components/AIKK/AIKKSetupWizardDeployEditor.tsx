import { useCallback, useState } from 'react';
import { Button } from '../../../../../openclaw/components/ui/button';
import {
  useAIKKDeployCheck,
  useAIKKDeployExecute,
  useAIKKFilesGenerate,
} from '../../../../../../apis/ai/aiKK';
import type { AIKKConfig } from '../../../../../../apis/ai/aiKK';

/** 部署编辑器属性 */
interface AIKKSetupWizardDeployEditorProps {
  /** 当前配置 */
  config: AIKKConfig;
}

/** aiKK 配置向导部署编辑器 */
export function AIKKSetupWizardDeployEditor({ config }: AIKKSetupWizardDeployEditorProps) {
  /** 操作状态文字 */
  const [statusText, setStatusText] = useState('可重新生成配置文件，或强制重新部署到当前 Agent。');
  /** 生成文件请求 */
  const [, generateFiles] = useAIKKFilesGenerate();
  /** 部署检查请求 */
  const [, checkDeploy] = useAIKKDeployCheck();
  /** 执行部署请求 */
  const [, executeDeploy] = useAIKKDeployExecute();

  /** 重新生成配置文件 */
  const handleGenerateFiles = useCallback(async () => {
    const response = await generateFiles({ data: { ...config, overwrite: true, backup: true } });
    setStatusText(response?.data?.success ? '配置文件已重新生成' : '配置文件生成失败');
  }, [config, generateFiles]);

  /** 强制重新部署 */
  const handleForceDeploy = useCallback(async () => {
    await checkDeploy();
    const response = await executeDeploy({ data: { force: true } });
    setStatusText(response?.data?.success ? '已强制重新部署' : '重新部署失败');
  }, [checkDeploy, executeDeploy]);

  return (
    <div className="rounded-lg border border-border/70 bg-background/60 p-4 space-y-3">
      <div className="text-[13px] text-foreground/80 leading-relaxed">{statusText}</div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={(): void => void handleGenerateFiles()}
          className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
        >
          重新生成配置文件
        </Button>
        <Button
          variant="outline"
          onClick={(): void => void handleForceDeploy()}
          className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
        >
          强制重新部署
        </Button>
      </div>
    </div>
  );
}

export default AIKKSetupWizardDeployEditor;
