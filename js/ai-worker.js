/* AS Forge AI worker (module worker). Loads ONNX Runtime Web and the Real-ESRGAN model from this same site, then enhances pictures
   on this device. Uses the graphics chip (WebGPU) when available, otherwise the CPU (WebAssembly). Nothing is uploaded. */
import '/js/ai-engine.js';

var BASE = '/js/vendor/ort-1.22.0/', MODEL = '/models/realesr-general-x4v3.onnx';
var ort = null, session = null, backend = '', modelBytes = null, retried = false;

function post(m, tr) { self.postMessage(m, tr || []); }
function fail(code, e) { var x = new Error(String(e && e.message || e || code)); x.code = code; return x; }

async function makeSession(eps) {
  return ort.InferenceSession.create(modelBytes, { executionProviders: eps, graphOptimizationLevel: 'all' });
}

async function load() {
  post({ t: 'status', text: 'Loading the AI engine…' });
  try {
    ort = await import(BASE + 'ort.webgpu.min.mjs');
    ort.env.wasm.wasmPaths = BASE; ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false;
  } catch (e) { throw fail('ENGINE', e); }
  post({ t: 'status', text: 'Getting the AI model…' });
  var res;
  try { res = await fetch(MODEL); if (!res.ok) throw new Error('HTTP ' + res.status); } catch (e) { throw fail('MODEL', e); }
  var len = +res.headers.get('content-length') || 0, reader = res.body.getReader(), chunks = [], got = 0, r;
  while (true) { r = await reader.read(); if (r.done) break; chunks.push(r.value); got += r.value.length; post({ t: 'dl', got: got, len: len }); }
  modelBytes = new Uint8Array(got); var at = 0; chunks.forEach(function (c) { modelBytes.set(c, at); at += c.length; }); chunks = null;
  var hasGpu = false;
  try { hasGpu = !!(self.navigator && navigator.gpu && await navigator.gpu.requestAdapter()); } catch (e) { hasGpu = false; }
  post({ t: 'status', text: 'Starting the AI…' });
  if (hasGpu) { try { session = await makeSession(['webgpu']); backend = 'webgpu'; } catch (e) { session = null; } }
  if (!session) { try { session = await makeSession(['wasm']); backend = 'wasm'; } catch (e) { throw fail('SESSION', e); } }
  post({ t: 'ready', backend: backend });
}

async function runTile(chw, w, h) {
  try {
    var out = await session.run(feed(chw, w, h));
    return out[session.outputNames[0]].data;
  } catch (e) {
    if (backend === 'webgpu' && !retried) { /* this graphics chip failed: switch to the CPU and try again */
      retried = true; session = await makeSession(['wasm']); backend = 'wasm'; post({ t: 'backend', backend: backend });
      var out2 = await session.run(feed(chw, w, h)); return out2[session.outputNames[0]].data;
    }
    throw fail('RUN', e);
  }
}
function feed(chw, w, h) { var f = {}; f[session.inputNames[0]] = new ort.Tensor('float32', chw, [1, 3, h, w]); return f; }

self.onmessage = async function (ev) {
  var m = ev.data;
  try {
    if (!session) await load(); else post({ t: 'ready', backend: backend });
    if (m.cmd === 'run') {
      var rgba = new Uint8ClampedArray(m.rgba);
      var out = await self.ASAI.enhance(rgba, m.w, m.h, {
        tile: 128, pad: 10, scale: 4, run: runTile,
        onProgress: function (d, t, eta) { post({ t: 'progress', done: d, total: t, eta: eta, backend: backend }); }
      });
      post({ t: 'done', out: out.buffer, w: m.w * 4, h: m.h * 4 }, [out.buffer]);
    }
  } catch (e) { post({ t: 'error', code: e && e.code || 'FAIL', message: String(e && e.message || e) }); }
};
