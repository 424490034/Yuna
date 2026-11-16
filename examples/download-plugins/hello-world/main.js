globalThis.yuna.registerHook('beforeCreate', function (request) {
  globalThis.yuna.log.info('hello from example.hello-world');
  return request;
});
