/* AS Forge video renderer (WebGL): bicubic scaling, adaptive sharpening, clarity, haze removal, portrait softening, colour, vignette,
   zoom/pan/rotate/flip, frame/logo overlay and text, all in one pass on the graphics chip. */
(function (root) {
  'use strict';
  var VS = 'attribute vec2 a;varying vec2 p;void main(){p=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}';
  var FS = [
    'precision highp float;varying vec2 p;uniform sampler2D V,T,X;uniform vec2 tx,nx;uniform vec4 R,S,B;',
    'uniform float bgm,sh,dn,br,ct,sa,wm,vg,bw,fd,ta,fl,bic,cl,hz,pt,rot,flp;',
    'float cr(float x){x=abs(x);return x<1.?1.5*x*x*x-2.5*x*x+1.:(x<2.?-.5*x*x*x+2.5*x*x-4.*x+2.:0.);}',
    'vec2 tc(vec2 v){if(flp>.5)v.x=1.-v.x;if(rot>.5)v=vec2(v.y,1.-v.x);return v;}',
    'vec3 smp(vec2 s){return texture2D(V,tc(s)).rgb;}',
    'vec3 bcs(vec2 s){s=tc(s);vec2 ps=s/tx-.5,f=fract(ps),b0=(floor(ps)+.5)*tx;vec3 sum=vec3(0.);',
    ' for(int j=-1;j<=2;j++){float wy=cr(float(j)-f.y);for(int i=-1;i<=2;i++){sum+=cr(float(i)-f.x)*wy*texture2D(V,b0+vec2(float(i),float(j))*tx).rgb;}}',
    ' return clamp(sum,0.,1.);}',
    'float lm(vec3 c){return dot(c,vec3(.299,.587,.114));}',
    'float sm(float a,float b,float x){return smoothstep(a,b,x);}',
    'vec3 fx(vec2 s){vec3 c=bic>.5?bcs(s):smp(s);',
    ' vec2 o=nx;vec3 a=smp(s+vec2(o.x,0.)),b=smp(s-vec2(o.x,0.)),d=smp(s+vec2(0.,o.y)),e=smp(s-vec2(0.,o.y));vec3 m=(a+b+d+e)*.25;float eg=sm(.015,.07,length(c-m));vec3 lo=min(min(min(a,b),min(d,e)),c),hi=max(max(max(a,b),max(d,e)),c);',
    ' if(dn>0.){float k=dn*60.;float wa=exp(-dot(a-c,a-c)*k),wb=exp(-dot(b-c,b-c)*k),wd=exp(-dot(d-c,d-c)*k),we=exp(-dot(e-c,e-c)*k);c=(c+a*wa+b*wb+d*wd+e*we)/(1.+wa+wb+wd+we);m=(a+b+d+e)*.25;}',
    ' if(pt>0.){float cb=-.1687*c.r-.3313*c.g+.5*c.b+.5,cq=.5*c.r-.4187*c.g-.0813*c.b+.5;float sk=sm(.30,.35,cb)*(1.-sm(.48,.5,cb))*sm(.52,.55,cq)*(1.-sm(.68,.70,cq));',
    '  vec3 w2=(a+b+d+e+smp(s+o*2.)+smp(s-o*2.)+smp(s+vec2(o.x,-o.y)*2.)+smp(s+vec2(-o.x,o.y)*2.)+c*2.)/10.;c=mix(c,w2,pt*.6*sk*(1.-eg));}',
    ' if(sh>0.){vec3 dd=(c-m)*sh*(.3+.7*eg);c+=clamp(dd,vec3(-.16),vec3(.16));c=clamp(c,lo-.025,hi+.025);}',
    ' if(cl>0.){vec3 w=(smp(s+vec2(o.x,0.)*7.)+smp(s-vec2(o.x,0.)*7.)+smp(s+vec2(0.,o.y)*7.)+smp(s-vec2(0.,o.y)*7.)+smp(s+o*5.)+smp(s-o*5.)+smp(s+vec2(o.x,-o.y)*5.)+smp(s+vec2(-o.x,o.y)*5.))*.125;c+=cl*(lm(c)-lm(w));}',
    ' return c;}',
    'void main(){vec3 c;',
    ' if(p.x>=R.x&&p.y>=R.y&&p.x<=R.x+R.z&&p.y<=R.y+R.w){vec2 s=S.xy+((p-R.xy)/R.zw)*S.zw;c=fx(s);}',
    ' else if(bgm>.5){vec2 s=B.xy+p*B.zw;vec3 a=vec3(0.);for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)a+=smp(s+vec2(float(i),float(j))*tx*14.);c=a/25.*.55;}',
    ' else c=vec3(0.);',
    ' if(hz>0.){c=(c-hz*.05)/(1.-hz*.09);}',
    ' c+=br;c=(c-.5)*ct+.5;float l=lm(c);c=mix(vec3(l),c,sa);c.r+=wm;c.b-=wm;',
    ' c=mix(c,vec3(lm(c)),bw);',
    ' if(fl>0.)c=mix(c,vec3(.5)+(c-.5)*.8+vec3(.04),fl);',
    ' vec2 q=p-.5;c*=1.-vg*dot(q,q)*1.7;',
    ' vec4 t0=texture2D(T,p);c=c*(1.-t0.a)+t0.rgb;',
    ' c*=fd;vec4 t=texture2D(X,p);c=c*(1.-t.a*ta)+t.rgb*ta;',
    ' gl_FragColor=vec4(clamp(c,0.,1.),1.);}'].join('\n');
  function sh(gl, type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('GL'); return s; }
  function GL(canvas) {
    var gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, alpha: false }); if (!gl) throw new Error('NOGL');
    var pr = gl.createProgram(); gl.attachShader(pr, sh(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl, gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('GL'); gl.useProgram(pr);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    function tex(unit) { var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0])); return t; }
    var tv = tex(0), tt = tex(1), tx2 = tex(2), U = {}, textOn = false;
    ['V', 'T', 'X', 'tx', 'nx', 'R', 'S', 'B', 'bgm', 'sh', 'dn', 'br', 'ct', 'sa', 'wm', 'vg', 'bw', 'fd', 'ta', 'fl', 'bic', 'cl', 'hz', 'pt', 'rot', 'flp'].forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
    gl.uniform1i(U.V, 0); gl.uniform1i(U.T, 1); gl.uniform1i(U.X, 2);
    function up(unit, t, cv) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
    /* fx: sharp, denoise, bright, contrast, sat, warm, vig, bw, fade, fl, clarity, haze, portrait, zoom, panx, pany, rotate, flip */
    return {
      setFrame: function (cv) { if (cv) up(1, tt, cv); else { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tt); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0])); } },
      setText: function (cv) { if (cv) { up(2, tx2, cv); textOn = true; } else textOn = false; },
      draw: function (src, sw, sh2, fit, f, textAlpha) {
        var W = canvas.width, H = canvas.height, oa = W / H, rot = f.rotate ? 1 : 0, ew = rot ? sh2 : sw, eh = rot ? sw : sh2, sa = ew / eh, R = [0, 0, 1, 1], S = [0, 0, 1, 1], B = [0, 0, 1, 1];
        function cover() { return sa > oa ? [(1 - oa / sa) / 2, 0, oa / sa, 1] : [0, (1 - sa / oa) / 2, 1, sa / oa]; }
        if (fit === 'cover') S = cover(); else { if (sa > oa) { var hh = oa / sa; R = [0, (1 - hh) / 2, 1, hh]; } else { var ww = sa / oa; R = [(1 - ww) / 2, 0, ww, 1]; } B = cover(); }
        var z = Math.max(1, f.zoom || 1); if (z > 1) { var mw = S[2] - S[2] / z, mh = S[3] - S[3] / z; S = [S[0] + mw / 2 + (f.panx || 0) * mw / 2, S[1] + mh / 2 + (f.pany || 0) * mh / 2, S[2] / z, S[3] / z]; }
        var up2 = [(S[2] / R[2]) / W, (S[3] / R[3]) / H];
        gl.viewport(0, 0, W, H);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tv); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
        gl.uniform2f(U.tx, 1 / sw, 1 / sh2); gl.uniform2f(U.nx, up2[0], up2[1]); gl.uniform4fv(U.R, R); gl.uniform4fv(U.S, S); gl.uniform4fv(U.B, B); gl.uniform1f(U.bgm, fit === 'blur' ? 1 : 0);
        gl.uniform1f(U.sh, f.sharp || 0); gl.uniform1f(U.dn, f.denoise || 0); gl.uniform1f(U.br, f.bright || 0); gl.uniform1f(U.ct, f.contrast == null ? 1 : f.contrast); gl.uniform1f(U.sa, f.sat == null ? 1 : f.sat);
        gl.uniform1f(U.wm, f.warm || 0); gl.uniform1f(U.vg, f.vig || 0); gl.uniform1f(U.bw, f.bw || 0); gl.uniform1f(U.fl, f.fl || 0); gl.uniform1f(U.fd, f.fade == null ? 1 : f.fade); gl.uniform1f(U.ta, textOn ? (textAlpha == null ? 1 : textAlpha) : 0);
        var scaleUp = (W * R[2]) / (S[2] * ew) > 1.15 || (H * R[3]) / (S[3] * eh) > 1.15;
        gl.uniform1f(U.bic, f.bicubic == null ? (scaleUp ? 1 : 0) : (f.bicubic ? 1 : 0)); gl.uniform1f(U.cl, f.clarity || 0); gl.uniform1f(U.hz, f.haze || 0); gl.uniform1f(U.pt, f.portrait || 0); gl.uniform1f(U.rot, rot); gl.uniform1f(U.flp, f.flip ? 1 : 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    };
  }
  root.ASGL = { create: GL };
})(window);
