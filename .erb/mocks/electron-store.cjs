// info electron-store 的 Jest mock
// info 模拟 electron-store 的接口，避免在测试中加载 ESM 模块

const Store = jest.fn().mockImplementation(function() {
  this.store = new Map();
  this.set = function(key, value) {
    this.store.set(key, value);
  };
  this.get = function(key, defaultValue) {
    return this.store.has(key) ? this.store.get(key) : defaultValue;
  };
  this.has = function(key) {
    return this.store.has(key);
  };
  this.delete = function(key) {
    this.store.delete(key);
  };
  this.clear = function() {
    this.store.clear();
  };
  Object.defineProperty(this, 'size', {
    get: function() { return this.store.size; }
  });
  this.onDidChange = function(key, callback) {
    return function() {};
  };
  this.onDidAnyChange = function(callback) {
    return function() {};
  };
  this.store = new Map();
});

module.exports = Store;
module.exports.default = Store;
module.exports.Options = function Options() {};