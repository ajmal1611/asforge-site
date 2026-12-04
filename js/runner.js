/* AS Forge job runner: runs image jobs in Web Workers (or on the main thread if workers are not available). */
(function (root) {
  'use strict';
  var cores = navigator.hardwareConcurrency || 2, mem = navigator.deviceMemory || 4;
  var coarse = root.matchMedia && root.matchMedia('(pointer:coarse)').matches;
  var poolSize = coarse ? 1 : Math.max(1, Math.min(3, cores >= 8 && mem >= 8 ? 3 : cores >= 4 ? 2 : 1));

  function create() {
    var workers = [], useWorkers = false, queue = [], mainBusy = false, nextId = 1;
    try {
      if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
        for (var i = 0; i < poolSize; i++) { var w = new Worker('/js/img-worker.js'); w.busy = null; w.onmessage = onMsg; w.onerror = fail; workers.push(w); }
        useWorkers = true;
      }
    } catch (e) { useWorkers = false; workers = []; }

    function fail() {
      var pending = [];
      workers.forEach(function (w) { if (w.busy) pending.push(w.busy); try { w.terminate(); } catch (e) {} });
      workers = []; useWorkers = false;
      pending.forEach(function (j) { queue.unshift(j); });
      pump();
    }
    function onMsg(ev) {
      var m = ev.data, w = this, job = w.busy;
      if (!job || job.id !== m.id) return;
      if (m.type === 'progress') { if (job.alive()) job.onProgress && job.onProgress(m.msg); }
      else if (m.type === 'thumb') { if (job.alive()) job.onThumb && job.onThumb(m.blob); }
      else { w.busy = null; if (job.alive()) job.onDone(m); pump(); }
    }
    function runMain(job) {
      mainBusy = true;
      ASImg.run(job.kind, job.file, job.opts, function (t) { if (job.alive() && job.onProgress) job.onProgress(t); }, function (t) { if (job.alive() && job.onThumb) job.onThumb(t); })
        .then(function (res) { return { type: 'done', blob: res.blob, name: res.name, meta: res.meta }; },
          function (err) { return { type: 'error', message: String(err && err.message || err) }; })
        .then(function (m) { mainBusy = false; if (job.alive()) job.onDone(m); pump(); });
    }
    function pump() {
      while (queue.length) {
        var job = queue[0];
        if (!job.alive()) { queue.shift(); continue; }
        if (useWorkers) {
          var free = workers.filter(function (w) { return !w.busy; })[0]; if (!free) return;
          queue.shift(); free.busy = job; job.onStart && job.onStart();
          free.postMessage({ id: job.id, kind: job.kind, file: job.file, opts: job.opts });
        } else {
          if (mainBusy) return; queue.shift(); job.onStart && job.onStart(); runMain(job);
        }
      }
    }
    return {
      submit: function (job) { job.id = nextId++; queue.push(job); pump(); },
      flush: function () { queue = queue.filter(function (j) { return j.alive(); }); }
    };
  }
  root.ASRun = { create: create };
})(window);
