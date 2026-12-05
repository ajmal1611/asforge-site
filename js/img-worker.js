/* AS Forge image worker: compresses one file at a time off the main thread. */
importScripts('/js/img-engine.js', '/js/office.js', '/js/pdfshrink.js');
self.onmessage = function (e) {
  var m = e.data;
  ASImg.run(m.kind || 'compress', m.file, m.opts, function (msg) {
    self.postMessage({ id: m.id, type: 'progress', msg: msg });
  }, function (t) {
    self.postMessage({ id: m.id, type: 'thumb', blob: t });
  }).then(function (res) {
    self.postMessage({ id: m.id, type: 'done', blob: res.blob, name: res.name, meta: res.meta });
  }, function (err) {
    self.postMessage({ id: m.id, type: 'error', message: String(err && err.message || err) });
  });
};
