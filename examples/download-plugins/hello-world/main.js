globalThis.yuna.registerHook('beforeCreate', function (request) {
  globalThis.yuna.log.info('hello from example.hello-world');
  return request;
});

globalThis.yuna.commands.register('inspect', function (payload) {
  var task = (payload && payload.task) || {};
  var params = (payload && payload.params) || {};
  globalThis.yuna.log.info('inspect ' + (task.gid || 'unknown'));
  return {
    gid: task.gid || null,
    name: task.name || null,
    status: task.status || null,
    dir: task.dir || null,
    note: params.note || null,
  };
});
