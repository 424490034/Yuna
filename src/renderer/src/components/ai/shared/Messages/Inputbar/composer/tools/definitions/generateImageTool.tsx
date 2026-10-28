// info 生成图片工具定义
// info 切换全局 enableGenerateImage 开关（AIControl），门控 generate_image 内置工具

import { useCallback, useEffect } from 'react';
import { GENERATE_IMAGE_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { getQuickPanelSearchAliases } from '../../quickPanel/searchAliases';
import { usePreference } from '../../../../../../../../hooks/usePreference';

// info 生成图片运行时上下文类型
type GenerateImageToolContext = ToolRenderContext<
  readonly [],
  readonly []
>;

// info 生成图片控制器 Hook — 全局模式
// info 通过 usePreference 读写 AIControl.enableGenerateImage，门控 generate_image 内置工具
const useGenerateImageToolController = ({ launcher }: {
  launcher: GenerateImageToolContext['launcher'];
}) => {
  const [imageModelId] = usePreference<string>('imageModelId');
  const [enableGenerateImage, setEnableGenerateImage] =
    usePreference<boolean>('enableGenerateImage');

  const enabled = enableGenerateImage ?? false;
  const disabledReason = imageModelId ? undefined : '未配置绘画模型';
  const isDisabled = Boolean(disabledReason);

  const handleToggle = useCallback(() => {
    if (isDisabled) return;
    setEnableGenerateImage(!enabled);
  }, [enabled, isDisabled, setEnableGenerateImage]);

  useEffect(() => {
    return launcher.registerLaunchers([
      {
        ...GENERATE_IMAGE_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'],
        label: '生成图片',
        description: '',
        searchAliases: getQuickPanelSearchAliases('生成图片', ['图片生成']),
        disabledReason,
        active: enabled,
        disabled: isDisabled,
        action: handleToggle,
      },
    ]);
  }, [disabledReason, enabled, handleToggle, isDisabled, launcher]);

  return { enabled, handleToggle };
};

// info 生成图片运行时组件
const GenerateImageToolRuntime = ({ context }: { context: GenerateImageToolContext }) => {
  const { launcher } = context;

  useGenerateImageToolController({ launcher });

  return null;
};

// info 生成图片工具定义
const generateImageTool = defineTool({
  key: 'generate_image',
  label: GENERATE_IMAGE_TOOLBAR_MANIFEST.label,

  visibleInScopes: GENERATE_IMAGE_TOOLBAR_MANIFEST.visibleInScopes,

  composer: {
    runtime: ({ context }) => {
      return <GenerateImageToolRuntime context={context} />;
    },
  },
});

export default generateImageTool;