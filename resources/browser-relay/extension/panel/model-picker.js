// info 侧边栏模型选择器：模型归一化、搜索过滤、按提供方分组与选中解析
// info 只处理纯数据，不访问 DOM 与网络，便于单测覆盖
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.panel = root.YunaRelay.panel || {};
  root.YunaRelay.panel.modelPicker = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 组装模型唯一键 */
  function modelKey(model) {
    return String(model.provider) + '/' + String(model.id);
  }

  /** 归一化单个模型；字段缺失返回 null */
  function normalizeModel(raw) {
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    var id = typeof raw.id === 'string' ? raw.id.trim() : '';
    var provider = typeof raw.provider === 'string' ? raw.provider.trim() : '';
    if (id === '' || provider === '') {
      return null;
    }
    var name = typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name.trim() : id;
    var contextWindow =
      typeof raw.contextWindow === 'number' && Number.isFinite(raw.contextWindow) && raw.contextWindow > 0
        ? Math.floor(raw.contextWindow)
        : null;
    return {
      id: id,
      provider: provider,
      name: name,
      key: modelKey({ provider: provider, id: id }),
      contextWindow: contextWindow,
    };
  }

  /** 归一化模型列表并按键去重 */
  function normalizeModels(list) {
    if (!Array.isArray(list)) {
      return [];
    }
    var seen = new Set();
    var result = [];
    for (var index = 0; index < list.length; index += 1) {
      var model = normalizeModel(list[index]);
      if (!model || seen.has(model.key)) {
        continue;
      }
      seen.add(model.key);
      result.push(model);
    }
    return result;
  }

  /** 按名称、标识与提供方过滤模型 */
  function filterModels(models, query) {
    var text = typeof query === 'string' ? query.trim().toLowerCase() : '';
    if (text === '') {
      return models.slice();
    }
    return models.filter(function (model) {
      return (
        model.name.toLowerCase().indexOf(text) >= 0 ||
        model.id.toLowerCase().indexOf(text) >= 0 ||
        model.provider.toLowerCase().indexOf(text) >= 0
      );
    });
  }

  /** 按提供方分组，保持提供方首次出现的顺序 */
  function groupModels(models) {
    var order = [];
    var buckets = {};
    for (var index = 0; index < models.length; index += 1) {
      var model = models[index];
      if (!buckets[model.provider]) {
        buckets[model.provider] = [];
        order.push(model.provider);
      }
      buckets[model.provider].push(model);
    }
    return order.map(function (provider) {
      return { provider: provider, models: buckets[provider] };
    });
  }

  /** 解析当前选中模型；找不到时回退第一项 */
  function resolveSelected(models, key) {
    if (models.length === 0) {
      return null;
    }
    for (var index = 0; index < models.length; index += 1) {
      if (models[index].key === key) {
        return models[index];
      }
    }
    return models[0];
  }

  /** 模型展示文案 */
  function formatModelLabel(model) {
    if (!model) {
      return '未选择模型';
    }
    return model.name + ' · ' + model.provider;
  }

  return {
    modelKey: modelKey,
    normalizeModel: normalizeModel,
    normalizeModels: normalizeModels,
    filterModels: filterModels,
    groupModels: groupModels,
    resolveSelected: resolveSelected,
    formatModelLabel: formatModelLabel,
  };
});
