// info 生成图片工具定义
// info 切换 assistant.settings.enableGenerateImage 的开关，门控 generate_image 内置工具

import { useEffect } from 'react';
import { GENERATE_IMAGE_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { getQuickPanelSearchAliases } from '../../quickPanel/searchAliases';

// info 生成图片运行时上下文类型
type GenerateImageToolContext = ToolRenderContext<
  readonly [],
  readonly []
>;

// info 生成图片运行时组件
// info TODO: 接入 usePreference / useAssistant 等 hooks 来读取绘画模型配置和助手设置
// info 当前为简化版本，避免依赖不存在的 hooks
const GenerateImageToolRuntime = ({ context }: { context: GenerateImageToolContext }) => {
  const { launcher, t } = context;

  // info TODO: 从 useAssistant 获取 assistant.settings.enableGenerateImage
  // info TODO: 从 usePreference('feature.paintings.default_model_id') 获取绘画模型 ID
  const enabled = false;
  const disabledReason = t('chat.input.generate_image_no_model', 'No painting model configured');
  const isDisabled = true;

  // info 注册 launcher
  useEffect(() => {
    return launcher.registerLaunchers([
      {
        ...GENERATE_IMAGE_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'],
        label: t('chat.input.generate_image', 'Generate Image'),
        description: '',
        searchAliases: getQuickPanelSearchAliases('generate image', ['image generation']),
        disabledReason,
        active: enabled,
        disabled: isDisabled,
        // info TODO: 实现 toggle 逻辑，调用 updateAssistant 切换 enableGenerateImage
        action: () => {
          // info TODO: 切换 assistant.settings.enableGenerateImage
        },
      },
    ]);
  }, [disabledReason, enabled, isDisabled, launcher, t]);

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