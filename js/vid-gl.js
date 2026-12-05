/* AS Forge video renderer (WebGL): crop, sharpen, denoise, colour, vignette, text overlay and fades in one pass on the graphics chip. */
(function (root) {
  'use strict';
  var VS = 'attribute vec2 a;varying vec2 p;void main(){p=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}';
  var FS = [
    'precision highp float;varying vec2 p;uniform sampler2D V,T;uniform vec2 tx;uniform vec4 R,S,B;uniform float bgm,sh,dn,br,ct,sa,wm,vg,bw,fd,ta,fl;',
    'vec3 smp(vec2 s){return texture2D(V,s).rgb;}',
    'vec3 fx(vec2 s){vec3 c=smp(s);',
    ' if(dn>0.||sh>0.){vec3 a=smp(s+vec2(tx.x,0.)),b=smp(s-vec2(tx.x,0.)),d=smp(s+vec2(0.,tx.y)),e=smp(s-vec2(0.,tx.y));',
    '  if(dn>0.){float k=dn*60.;float wa=exp(-dot(a-c,a-c)*k),wb=exp(-dot(b-c,b-c)*k),wd=exp(-dot(d-c,d-c)*k),we=exp(-dot(e-c,e-c)*k);c=(c+a*wa+b*wb+d*wd+e*we)/(1.+wa+wb+wd+we);}',
    '  if(sh>0.){vec3 m=(a+b+d+e)*.25;c=c+sh*(c-m);}}',
    ' return c;}',
    'void main(){vec3 c;',
    ' if(p.x>=R.x&&p.y>=R.y&&p.x<=R.x+R.z&&p.y<=R.y+R.w){vec2 s=S.xy+((p-R.xy)/R.zw)*S.zw;c=fx(s);}',
    ' else if(bgm>.5){vec2 s=B.xy+p*B.zw;vec3 a=vec3(0.);for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)a+=smp(s+vec2(float(i),float(j))*tx*14.);c=a/25.*.55;}',
    ' else c=vec3(0.);',
    ' c+=br;c=(c-.5)*ct+.5;float l=dot(c,vec3(.299,.587,.114));c=mix(vec3(l),c,sa);c.r+=wm;c.b-=wm;',
    ' c=mix(c,vec3(dot(c,vec3(.299,.587,.114))),bw);',
    ' if(fl>0.)c=mix(c,vec3(.5)+(c-.5)*.8+vec3(.04),fl);',
    ' vec2 q=p-.5;c*=1.-vg*dot(q,q)*1.7;',
    ' c*=fd;vec4 t=texture2D(T,p);c=c*(1.-t.a*ta)+t.rgb*ta;',
    ' gl_FragColor=vec4(clamp(c,0.,1.),1.);}'].join('\n');
  function sh(gl, type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('GL'); return s; }
  function GL(canvas) {
    var gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, alpha: false }); if (!gl) throw new Error('NOGL');
    var pr = gl.createProgram(); gl.attachShader(pr, sh(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl, gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('GL'); gl.useProgram(pr);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    function tex(unit) { var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); return t; }
    var tv = tex(0), tt = tex(1), U = {};
    ['V', 'T', 'tx', 'R', 'S', 'B', 'bgm', 'sh', 'dn', 'br', 'ct', 'sa', 'wm', 'vg', 'bw', 'fd', 'ta', 'fl'].forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
    gl.uniform1i(U.V, 0); gl.uniform1i(U.T, 1);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tt); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    var textOn = false;
    /* fit: 'cover' | 'contain' | 'blur'. fx: {sharp, denoise, bright, contrast, sat, warm, vig, bw, fade, fl} */
    return {
      setText: function (cv) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tt); if (cv) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); textOn = true; } else { textOn = false; } },
      draw: function (src, sw, sh2, fit, f, textAlpha) {
        var W = canvas.width, H = canvas.height, oa = W / H, sa = sw / sh2, R = [0, 0, 1, 1], S = [0, 0, 1, 1], B = [0, 0, 1, 1];
        function coverRegion() { return sa > oa ? [(1 - oa / sa) / 2, 0, oa / sa, 1] : [0, (1 - sa / oa) / 2, 1, sa / oa]; }
        if (fit === 'cover') S = coverRegion();
        else { if (sa > oa) { var hh = oa / sa; R = [0, (1 - hh) / 2, 1, hh]; } else { var ww = sa / oa; R = [(1 - ww) / 2, 0, ww, 1]; } B = coverRegion(); }
        gl.viewport(0, 0, W, H);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tv); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tt);
        gl.uniform2f(U.tx, 1 / sw, 1 / sh2); gl.uniform4fv(U.R, R); gl.uniform4fv(U.S, S); gl.uniform4fv(U.B, B); gl.uniform1f(U.bgm, fit === 'blur' ? 1 : 0);
        gl.uniform1f(U.sh, f.sharp || 0); gl.uniform1f(U.dn, f.denoise || 0); gl.uniform1f(U.br, f.bright || 0); gl.uniform1f(U.ct, f.contrast == null ? 1 : f.contrast); gl.uniform1f(U.sa, f.sat == null ? 1 : f.sat);
        gl.uniform1f(U.wm, f.warm || 0); gl.uniform1f(U.vg, f.vig || 0); gl.uniform1f(U.bw, f.bw || 0); gl.uniform1f(U.fl, f.fl || 0); gl.uniform1f(U.fd, f.fade == null ? 1 : f.fade); gl.uniform1f(U.ta, textOn ? (textAlpha == null ? 1 : textAlpha) : 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    };
  }
  root.ASGL = { create: GL };
})(window);
