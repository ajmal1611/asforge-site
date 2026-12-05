/* AS Forge AI tiling engine. Cuts a picture into overlapping tiles, runs each one through an AI model (supplied as run()),
   and stitches the results. The overlap is cropped away, so there are no visible seams. Works in a page or a worker. */
(function (root) {
  'use strict';
  async function enhance(rgba, W, H, o) {
    var T = o.tile || 128, P = o.pad == null ? 10 : o.pad, S = o.scale || 4, core = T - 2 * P;
    if (core < 8 || !o.run) throw new Error('BADTILE');
    var nx = Math.ceil(W / core), ny = Math.ceil(H / core), total = nx * ny, OW = W * S, OH = H * S;
    var out = new Uint8ClampedArray(OW * OH * 4), plane = T * T, chw = new Float32Array(3 * plane), TS = T * S, tplane = TS * TS;
    var done = 0, t0 = Date.now(), tx, ty, x0, y0, xx, yy, sx, sy, p, i, q, ox, oy, res, row;
    for (ty = 0; ty < ny; ty++) {
      for (tx = 0; tx < nx; tx++) {
        if (o.cancelled && o.cancelled()) throw new Error('CANCELLED');
        x0 = tx * core; y0 = ty * core;
        for (yy = 0; yy < T; yy++) {
          sy = y0 - P + yy; sy = sy < 0 ? 0 : sy >= H ? H - 1 : sy;
          for (xx = 0; xx < T; xx++) {
            sx = x0 - P + xx; sx = sx < 0 ? 0 : sx >= W ? W - 1 : sx;
            p = (sy * W + sx) * 4; i = yy * T + xx;
            chw[i] = rgba[p] / 255; chw[plane + i] = rgba[p + 1] / 255; chw[2 * plane + i] = rgba[p + 2] / 255;
          }
        }
        res = await o.run(chw, T, T);
        if (!res || res.length !== 3 * tplane) throw new Error('BADOUT');
        var ox0 = (x0 - P) * S, oy0 = (y0 - P) * S, yEnd = Math.min(H, y0 + core) * S, xEnd = Math.min(W, x0 + core) * S;
        for (oy = y0 * S; oy < yEnd; oy++) {
          row = (oy - oy0) * TS - ox0;
          for (ox = x0 * S; ox < xEnd; ox++) {
            i = row + ox; q = (oy * OW + ox) * 4;
            out[q] = res[i] * 255; out[q + 1] = res[tplane + i] * 255; out[q + 2] = res[2 * tplane + i] * 255; out[q + 3] = 255;
          }
        }
        done++;
        if (o.onProgress) { var el = Date.now() - t0; o.onProgress(done, total, done < total ? el / done * (total - done) : 0); }
      }
    }
    return out;
  }
  root.ASAI = { enhance: enhance };
})(typeof self !== 'undefined' ? self : this);
