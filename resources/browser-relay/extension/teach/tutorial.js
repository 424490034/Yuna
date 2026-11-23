// info 教学教程生成：把录制步骤描述为可读教程与可复用快捷指令提示词
// info 不访问 DOM，输出纯文本
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.teach = root.YunaRelay.teach || {};
  root.YunaRelay.teach.tutorial = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 提取主机名 */
  function hostOf(url) {
    if (typeof url !== 'string' || url === '') {
      return '未知页面';
    }
    try {
      return new URL(url).host || url;
    } catch (error) {
      return url;
    }
  }

  /** 描述一个录制步骤 */
  function describeStep(step) {
    var target = step.name || step.text || step.selector || '页面';
    switch (step.kind) {
      case 'click':
        return '点击「' + target + '」';
      case 'type':
        return step.value ? '在「' + target + '」输入「' + step.value + '」' : '在「' + target + '」输入内容';
      case 'select':
        return '在「' + target + '」选择「' + (step.value || '') + '」';
      case 'key':
        return '按下 ' + (step.key || '按键');
      case 'navigate':
        return '访问 ' + hostOf(step.url);
      default:
        return '执行操作';
    }
  }

  /**
   * 生成 Markdown 教程
   * @param {object[]} steps 步骤
   * @param {{title?:string,includeSelector?:boolean,includeUrl?:boolean}} options 选项
   */
  function generateTutorial(steps, options) {
    var settings = options && typeof options === 'object' ? options : {};
    var includeSelector = settings.includeSelector !== false;
    var includeUrl = settings.includeUrl !== false;
    var title = typeof settings.title === 'string' && settings.title !== '' ? settings.title : '操作教程';
    var list = Array.isArray(steps) ? steps : [];
    var lines = ['# ' + title, ''];
    if (list.length === 0) {
      lines.push('暂无录制步骤。');
      return lines.join('\n');
    }
    for (var index = 0; index < list.length; index += 1) {
      var step = list[index];
      var line = String(index + 1) + '. ' + describeStep(step);
      if (includeUrl && typeof step.url === 'string' && step.url !== '') {
        line += '（' + hostOf(step.url) + '）';
      }
      lines.push(line);
      if (includeSelector && typeof step.selector === 'string' && step.selector !== '') {
        lines.push('   - 选择器：`' + step.selector + '`');
      }
      if (typeof step.narration === 'string' && step.narration !== '') {
        lines.push('   - 说明：' + step.narration);
      }
    }
    lines.push('');
    lines.push('完成以上步骤后确认页面状态并结束。');
    return lines.join('\n');
  }

  /**
   * 生成可复用快捷指令提示词
   * @param {object[]} steps 步骤
   */
  function buildShortcutPrompt(steps) {
    var list = Array.isArray(steps) ? steps : [];
    var lines = ['请为以下浏览器操作编写可复用的快捷指令提示词：', ''];
    for (var index = 0; index < list.length; index += 1) {
      var step = list[index];
      var line = String(index + 1) + '. ' + describeStep(step) + ' — ' + step.url;
      lines.push(line);
      if (typeof step.selector === 'string' && step.selector !== '') {
        lines.push('   选择器：`' + step.selector + '`');
      }
    }
    lines.push('');
    lines.push('请描述操作目标与步骤，说明下次需要重新获取的输入，只输出提示词正文。');
    return lines.join('\n');
  }

  return {
    hostOf: hostOf,
    describeStep: describeStep,
    generateTutorial: generateTutorial,
    buildShortcutPrompt: buildShortcutPrompt,
  };
});
