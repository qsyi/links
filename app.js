/* ダーク / ライト。選ぶまでは端末の設定に合わせ、選んだら次からもそれで開く */
const theme = { light: document.documentElement.dataset.theme === 'light' };
(() => {
  const b = document.querySelector('.theme'), os = matchMedia('(prefers-color-scheme: light)');
  const saved = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
  const set = light => {
    theme.light = light; document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.querySelector('meta[name=theme-color]').content = light ? '#F1F1F8' : '#1C1C26';
    b.setAttribute('aria-label', light ? 'ダークモードにする' : 'ライトモードにする'); dispatchEvent(new Event('theme'));
  };
  b.onclick = () => { set(!theme.light); try { localStorage.setItem('theme', theme.light ? 'light' : 'dark'); } catch {} };
  os.addEventListener('change', () => { if (!saved()) set(os.matches); });
  set(theme.light);
})();

/* 次の写真までの進み具合(切り替え中は null)と、ピントの位置 */
const photo = { since: 0, progress: () => null, x: 0, y: 0, k: 0 };

/* 左の写真: 奥行き(s*d.webp、白=手前)でカーソルの方へ少し傾き、カーソルのまわりにピントが合う。暗い幕が上から下へ走ると次の写真に変わる */
(() => {
  const btn = document.querySelector('.pic'), c = btn.querySelector('canvas'), gl = c.getContext('webgl2', { antialias: false }), x = gl ? null : c.getContext('2d');
  /* [ファイル, 顔の中心の横位置, 縦位置] (画像の左上0〜右下1) */
  const files = [['s1', .54, .72], ['s4', .47, .63], ['s5', .56, .5]];
  const load = src => Object.assign(new Image, { src });
  /* ライトは背景だけ明るい s*l.webp。使うモードの分だけ読み込む */
  const sets = {}, album = () => sets[theme.light] ??= files.map(([n, fx, fy]) => ({ img: load(n + (theme.light ? 'l' : '') + '.webp'), dep: load(n + 'd.webp'), fx, fy }));
  let pics = album();
  const ready = p => p.ok ??= Promise.all([p.img.decode(), gl && p.dep.decode()]).then(() => { if (gl) { p.tex = tex(p.img); p.map = tex(p.dep); } }).catch(() => { p.ok = null; });
  const HOLD = 8000;
  let cur = 0, timer, run = 0, cut = null, loop = false, last = 0;
  const to = { mx: 0, my: 0, k: 0 }, at = { mx: 0, my: 0 };
  photo.progress = () => photo.since ? Math.min(1, (performance.now() - photo.since) / HOLD) : null;
  const next = () => { photo.since = performance.now(); timer = setTimeout(go, HOLD); };
  /* 顔が横の真ん中に来る大きさまで拡大する(最大1.3倍)。縦は、画像の端が出ない範囲で真ん中へ寄せる */
  const box = p => {
    const W = p.img.naturalWidth, H = p.img.naturalHeight, cover = Math.max(c.width / W, c.height / H), s = Math.min(cover * 1.3, Math.max(cover, c.width / 2 / W / Math.min(p.fx, 1 - p.fx)));
    const put = (size, img, f) => Math.min(0, Math.max(size - img, size / 2 - img * f));
    return [put(c.width, W * s, p.fx), put(c.height, H * s, p.fy), W * s, H * s];
  };

  let u, tex;
  if (gl) {
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); gl.attachShader(pr, o); };
    const pr = gl.createProgram();
    sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.,0,1);}');
    sh(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float; out vec4 o;
uniform sampler2D A,Ad,B,Bd; uniform vec4 ra,rb; uniform vec2 R,m; uniform vec3 s,f,v;
vec3 look(sampler2D t,sampler2D d,vec4 r,vec2 p){
  p=(p-R*.5)/1.012+R*.5; vec2 q=(p-r.xy)/r.zw, g=m*R.x*.012/r.zw; float h=.5;
  for(int i=0;i<4;i++) h=mix(h,texture(d,q-g*(h-.45)).r,.7);
  q-=g*(h-.45);
  float l=min(R.x,R.y), b=f.z*smoothstep(.34,1.,distance(p,f.xy)/l)*l*.0062;
  if(b<.4) return texture(t,q).rgb;
  vec3 a=vec3(0); for(int i=0;i<24;i++){float k=sqrt((float(i)+.5)/24.)*b,w=float(i)*2.39996; a+=texture(t,q+vec2(cos(w),sin(w))*k/r.zw).rgb;} return a/24.;
}
void main(){
  vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);
  if(p.y<s.y) o=vec4(look(B,Bd,rb,p),1);
  else if(p.y>=s.x) o=vec4(look(A,Ad,ra,p),1);
  else o=vec4(p.y>=s.x-s.z?vec3(.941,.647,.741):v,1);
}`);
    gl.linkProgram(pr); gl.useProgram(pr); u = n => gl.getUniformLocation(pr, n); ['A', 'Ad', 'B', 'Bd'].forEach((n, i) => gl.uniform1i(u(n), i));
    const names = {}; const find = u; u = n => names[n] ??= find(n);
    tex = img => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(w => gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE)); return t;
    };
  }

  /* 幕の上端 b より上は次の写真、下端 a より下は今の写真 */
  const paint = (from, dest, a, b) => {
    const W = c.width, H = c.height, e = Math.max(1, Math.round(H / 500));
    if (gl) {
      if (!from.tex || !dest.tex) return;
      const d = W / (btn.clientWidth || 1); gl.viewport(0, 0, W, H);
      [from.tex, from.map, dest.tex, dest.map].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
      gl.uniform4f(u('ra'), ...box(from)); gl.uniform4f(u('rb'), ...box(dest)); gl.uniform2f(u('R'), W, H); gl.uniform2f(u('m'), at.mx, at.my); gl.uniform3f(u('s'), a, b, e); gl.uniform3f(u('f'), photo.x * d, photo.y * d, photo.k); gl.uniform3f(u('v'), ...(theme.light ? [.824, .843, .953] : [.063, .063, .094]));
      gl.drawArrays(gl.TRIANGLES, 0, 3); return;
    }
    const put = (p, y, h) => { if (h <= 0) return; x.save(); x.beginPath(); x.rect(0, y, W, h); x.clip(); x.drawImage(p.img, ...box(p)); x.restore(); };
    put(dest, 0, b); put(from, a, H - a);
    if (a > b) { x.fillStyle = theme.light ? '#D2D7F3' : '#101018'; x.fillRect(0, b, W, a - b); x.fillStyle = '#F0A5BD'; x.fillRect(0, a - e, W, e); }
  };
  const frame = t => {
    const dt = Math.min(50, Math.max(0, t - last)), g = 1 - Math.exp(-dt / 160); last = t;
    at.mx += (to.mx - at.mx) * g; at.my += (to.my - at.my) * g; photo.k += (to.k - photo.k) * (1 - Math.exp(-dt / 180));
    let busy = Math.abs(to.mx - at.mx) + Math.abs(to.my - at.my) + Math.abs(to.k - photo.k) > .002;
    if (!busy) { at.mx = to.mx; at.my = to.my; photo.k = to.k; }
    if (cut) {
      const p = Math.min(1, Math.max(0, t - cut.t0) / 620), io = v => v < .5 ? 4 * v ** 3 : 1 - (2 - 2 * v) ** 3 / 2, H = c.height;
      paint(cut.from, cut.dest, Math.round(io(Math.min(1, p / .72)) * H), Math.round(io(Math.max(0, (p - .28) / .72)) * H)); busy = true;
      if (p === 1) { cut = null; next(); }
    } else paint(pics[cur], pics[cur], 0, 0);
    loop = busy; if (busy) requestAnimationFrame(frame);
  };
  const wake = () => { if (!loop) { loop = true; last = performance.now(); requestAnimationFrame(frame); } };
  const fit = () => { const d = Math.min(devicePixelRatio, 2); c.width = btn.clientWidth * d; c.height = btn.clientHeight * d; if (pics[cur].img.naturalWidth) paint(pics[cur], pics[cur], 0, 0); };
  const go = async () => {
    clearTimeout(timer); photo.since = 0;
    const from = pics[cur], dest = pics[cur = (cur + 1) % pics.length], id = ++run;
    await ready(dest); if (id !== run) return;
    cut = { from, dest, t0: performance.now() }; wake();
  };
  /* 傾きはページのどこでも、ピントは写真の上だけ。指には反応しない */
  addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    to.mx = e.clientX / innerWidth * 2 - 1; to.my = e.clientY / innerHeight * 2 - 1;
    const q = btn.getBoundingClientRect(), inside = e.clientX < q.right && e.clientY < q.bottom && e.clientY > q.top;
    to.k = inside ? 1 : 0; if (inside) { photo.x = e.clientX - q.left; photo.y = e.clientY - q.top; }
    wake();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { to.mx = to.my = to.k = 0; wake(); });
  new ResizeObserver(fit).observe(btn);
  ready(pics[0]).then(() => { fit(); next(); });
  /* モードを変えたら、同じ写真のもう一方の版に入れ替える */
  addEventListener('theme', async () => {
    pics = album(); const id = ++run; clearTimeout(timer); photo.since = 0;
    await ready(pics[cur]); if (id !== run) return; cut = null; fit(); next();
  });
  btn.onclick = go;
})();

/* 画面の枠: 四隅の線、次の写真まで細い線の上を走る光、カーソルを合わせたリンクを指す縦の目盛り */
(() => {
  const c = document.querySelector('.finder'), x = c.getContext('2d'), pic = document.querySelector('.pic'), side = document.querySelector('.side');
  const WHITE = [244, 244, 250], DARK = [26, 26, 46], PINK = [240, 165, 189], ITEMS = '.links a';
  let l, t, r, b, W, H, phone, p = 0;
  const fit = () => {
    const d = Math.min(devicePixelRatio, 2); phone = innerWidth <= 800; const m = phone ? 10 : 20; W = c.clientWidth; H = c.clientHeight; c.width = W * d; c.height = H * d;
    x.setTransform(d, 0, 0, d, 0, 0); x.lineWidth = 1.5; x.shadowColor = '#14141C'; x.shadowBlur = 7;
    l = t = m + .5; r = Math.round(W) - m - .5; b = Math.round(H) - m - .5;
  };
  const rgb = a => `rgb(${a.map(Math.round)})`;
  /* ライトでは濃い線、ダークでは白い線(影も合わせる) */
  const ink = () => { x.shadowColor = theme.light ? '#F1F1F8' : '#14141C'; return theme.light ? DARK : WHITE; };
  const line = (col, ...pts) => { x.strokeStyle = col; x.beginPath(); pts.forEach(([a, e]) => x.lineTo(a, e)); x.stroke(); };
  const needle = (col, ...pts) => { x.fillStyle = col; x.beginPath(); pts.forEach(([a, e]) => x.lineTo(a, e)); x.fill(); };

  /* PCは写真の下、スマホは画面の上(写真の下は名前と重なるため) */
  const time = () => {
    p = photo.progress() ?? p * .8;
    const L = l, R = phone ? r : pic.clientWidth - 24.5, y = phone ? t : b, w = Math.min(280, (R - L) * .6), a = (L + R - w) / 2, h = a + w * p, tail = 70, from = Math.max(a, h - tail);
    x.save(); x.lineWidth = 1; x.globalAlpha = .5; const on = ink(), pale = on === DARK, tip = pale ? '#A8476A' : '#FFFFFF'; line(rgb(on), [a, y], [a + w, y]); x.globalAlpha = 1;
    const g = x.createLinearGradient(h - tail, 0, h, 0); g.addColorStop(0, pale ? '#D4809A00' : '#F0A5BD00'); g.addColorStop(.8, pale ? '#D4809A' : '#F0A5BD'); g.addColorStop(1, tip);
    x.lineWidth = 2; if (h > from) line(g, [from, y], [h, y]);
    /* 暗い影を敷いてから光らせる(明るい写真の上でも見えるように) */
    x.fillStyle = tip; x.beginPath(); x.arc(h, y, 2, 0, 7); x.fill(); x.shadowColor = '#F0A5BD'; x.shadowBlur = 10; x.fill(); x.restore();
  };

  /* 長い線が各リンクの高さ。合わせたリンクへ針が動き、まわりの線が伸びて項目の色になる */
  let over = null, ny = null, v = 0, k = 0, col = PINK;
  const pick = e => { over = e.pointerType === 'touch' ? null : e.target.closest?.(ITEMS) ?? null; };
  side.addEventListener('pointerover', pick); side.addEventListener('pointerleave', () => { over = null; });
  side.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) over = e.target.closest(ITEMS); }); side.addEventListener('focusout', () => { over = null; });
  const tone = el => { const h = getComputedStyle(el).getPropertyValue('--c').trim(); return h ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) * (theme.light ? 1 : .6) + (theme.light ? 0 : 255 * .4)) : PINK; };
  const menu = dt => {
    const mid = el => { const q = el.getBoundingClientRect(); return q.top + q.height / 2; };
    const ys = [...side.querySelectorAll(ITEMS)].map(mid); if (!ys.length) return;
    if (over && !over.isConnected) over = null;
    k += ((over ? 1 : 0) - k) * (1 - Math.exp(-dt / 90));
    if (over) {
      const to = mid(over), goal = tone(over); if (ny === null || k < .05) { ny = to; v = 0; }
      for (let n = 0; n < 4; n++) { const h = dt / 4000; v += ((to - ny) * 420 - v * 30) * h; ny += v * h; }
      col = col.map((a, i) => a + (goal[i] - a) * (1 - Math.exp(-dt / 70)));
    }
    const base = ink();
    const tick = (y, len) => { const near = ny === null ? 0 : k * Math.exp(-(((y - ny) / 20) ** 2)); x.globalAlpha = .6 + .4 * near; line(rgb(base.map((a, i) => a + (col[i] - a) * near)), [r, y], [r - len - 8 * near, y]); };
    for (let y = ys[0]; y <= ys.at(-1) + .1; y += 9) if (!ys.some(q => Math.abs(q - y) < 5)) tick(y, 6);
    ys.forEach(y => tick(y, 12));
    if (k > .02) { x.globalAlpha = k; needle(rgb(col), [r - 23, ny], [r - 30, ny - 4], [r - 30, ny + 4]); }
    x.globalAlpha = 1;
  };

  /* 写真の上では、カーソルのまわりに小さな枠が寄ってピントが合う */
  const focus = () => {
    const k = photo.k; if (k < .01) return; const q = pic.getBoundingClientRect(), cx = q.left + photo.x, cy = q.top + photo.y, h = 42 + 34 * (1 - k);
    const on = rgb(ink()); x.globalAlpha = k; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) line(on, [cx + i * (h - 11), cy + j * h], [cx + i * h, cy + j * h], [cx + i * h, cy + j * (h - 11)]); x.globalAlpha = 1;
  };
  let last = performance.now();
  const frame = now => {
    const dt = Math.min(50, Math.max(0, now - last)); last = now;
    x.clearRect(0, 0, W, H);
    for (const [a, e, i, j] of [[l, t, 22, 22], [r, t, -22, 22], [r, b, -22, -22], [l, b, 22, -22]]) line(rgb(ink()), [a + i, e], [a, e], [a, e + j]);
    time(); focus(); if (!phone) menu(dt);
    requestAnimationFrame(frame);
  };
  new ResizeObserver(fit).observe(c); fit(); requestAnimationFrame(frame);
})();

/* カーソルを動かすと小さなハートが生まれ、その場でふわっと漂って消える */
(() => {
  const c = document.querySelector('.swarm'), x = c.getContext('2d');
  const heart = new Path2D('M0 9C-2.4 5.2 -7.8 1.8 -7.8 -3.6C-7.8 -8.9 -2.1 -9.4 0 -4C2.1 -9.4 7.8 -8.9 7.8 -3.6C7.8 1.8 2.4 5.2 0 9Z');
  const DARK = ['#E29CB2', '#E29CB2', '#F5C3D2', '#7B87E0', '#EDEDF5'], PALE = ['#D4809A', '#D4809A', '#E29CB2', '#4A58C4', '#C0607E'];
  const GAP = 44, MAX = 24;
  let mx, my, gone = 0, run = false, last = 0, hs = [];
  const fit = () => { const d = Math.min(devicePixelRatio, 2); c.width = innerWidth * d; c.height = innerHeight * d; x.setTransform(d, 0, 0, d, 0, 0); };
  const born = (px, py) => {
    if (hs.length >= MAX) hs.shift();
    const a = Math.random() * 6.28, k = .2 + Math.random() * .4, col = theme.light ? PALE : DARK;
    hs.push({ x: px + Math.cos(a) * 8, y: py + Math.sin(a) * 8, vx: Math.cos(a) * k, vy: Math.sin(a) * k,
      a, s: .25 + Math.random() ** 1.6 * .5, age: 0, life: 800 + Math.random() * 700, c: col[Math.random() * col.length | 0] });
  };
  const loop = t => {
    const ms = Math.min(34, t - last), dt = ms / 16.7; last = t;
    x.clearRect(0, 0, innerWidth, innerHeight);
    hs = hs.filter(h => (h.age += ms) < h.life);
    for (const h of hs) {
      const p = h.age / h.life;
      /* カーソルの方へほんの少し寄りながら、ゆっくり浮く。速さには上限をつける */
      const dx = mx - h.x, dy = my - h.y, d = Math.hypot(dx, dy) || 1, pull = p < .4 ? .05 : 0;
      h.vx += (dx / d * pull + Math.cos(h.a) * .012) * dt; h.vy += (dy / d * pull + Math.sin(h.a) * .012 - .02) * dt;
      const k = Math.min(1, .9 / (Math.hypot(h.vx, h.vy) || 1)) * Math.pow(.98, dt); h.vx *= k; h.vy *= k; h.x += h.vx * dt; h.y += h.vy * dt;
      const s = h.s * Math.min(1, h.age / 120) * (1 - .35 * p);
      x.save(); x.globalAlpha = Math.min(1, (1 - p) / .5); x.translate(h.x, h.y); x.rotate(Math.max(-.6, Math.min(.6, h.vx * .4)));
      x.scale(s, s); x.fillStyle = h.c; x.fill(heart); x.restore();
    }
    if (hs.length) requestAnimationFrame(loop); else run = false;
  };
  addEventListener('pointermove', e => {
    const nx = e.clientX, ny = e.clientY;
    if (mx === undefined) { mx = nx; my = ny; return; }
    const dx = nx - mx, dy = ny - my, d = Math.hypot(dx, dy); gone += d;
    const n = Math.min(6, Math.floor(gone / GAP)); if (n) gone %= GAP;
    for (let i = 1; i <= n; i++) born(mx + dx * i / n, my + dy * i / n);
    mx = nx; my = ny;
    if (hs.length && !run) { run = true; last = performance.now(); requestAnimationFrame(loop); }
  }, { passive: true });
  addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { mx = e.clientX; my = e.clientY; gone = 0; } }, { passive: true });
  addEventListener('resize', fit); fit();
})();

/* いまの音の強さ(8帯域: 低音→高音)。spectrum/曲ID.bin があればそれを、なければ SoundCloud の波形を使う */
const SPECTRA = [2463575427, 2467684521];
const sound = (() => {
  const b = new Float32Array(8);
  let pos = 0, at = 0, on = false, dur = 1, id = 0, spec = null, wave = null, lo = 0, hi = 1;
  /* 音源の解析がない曲は、BPM160 の2拍ごとに帯域をばらばらに跳ねさせ、高さだけ実際の音量に合わせる */
  const hit = (t, i) => { const n = Math.floor(t / 750), u = t / 750 - n; return (.25 + .75 * (Math.abs(Math.sin(n % 997 * 12.99 + i * 78.2) * 43758.5) % 1)) * (1 - u) ** 2; };
  const where = () => on ? Math.min(dur, pos + performance.now() - at) : pos;
  return {
    async track(s) {
      if (!s || s.id === id) return;
      const me = id = s.id; dur = s.duration; spec = wave = null;
      try {
        if (SPECTRA.includes(me)) { const d = new Uint8Array(await (await fetch(`spectrum/${me}.bin`)).arrayBuffer()); if (me === id) spec = d; return; }
        const j = await (await fetch(s.waveform_url.replace('.png', '.json'))).json(); if (me !== id) return;
        wave = j.samples.map(v => v / j.height); const q = [...wave].sort((x, y) => x - y); lo = q[q.length * .05 | 0]; hi = q[q.length * .97 | 0];
      } catch { /* 取れないときは波がゆるく揺れるだけ */ }
    },
    at(ms) { const now = where(); pos = Math.abs(now - ms) > 250 ? ms : now + (ms - now) * .15; at = performance.now(); on = true; },
    stop() { pos = where(); on = false; },
    tick(t, dt) {
      const ms = where() + 120;
      for (let i = 0; i < 8; i++) {
        let v = 0;
        if (on && spec) { const f = ms / 40, k = Math.min(spec.length / 8 - 2, f | 0), m = Math.min(1, f - k); v = (spec[k * 8 + i] * (1 - m) + spec[k * 8 + 8 + i] * m) / 255; }
        else if (on && wave) { const f = ms / dur * wave.length, k = Math.min(wave.length - 2, f | 0), m = Math.min(1, f - k); v = (.55 + .45 * Math.max(0, Math.min(1, (wave[k] * (1 - m) + wave[k + 1] * m - lo) / (hi - lo || 1)))) * (.15 + .85 * hit(t, i)); }
        b[i] += (v - b[i]) * (1 - Math.exp(-dt / (v > b[i] ? 12 : 110)));
      }
      return b;
    }
  };
})();

/* 右の背景: 音に合わせて満ち引きする波 */
(() => {
  const side = document.querySelector('.side'), c = document.createElement('canvas'), x = c.getContext('2d'), e = new Float32Array(8);
  c.className = 'waves'; c.setAttribute('aria-hidden', 'true'); side.append(c);
  new ResizeObserver(() => { const d = Math.min(devicePixelRatio, 1.5); c.width = side.clientWidth * d; c.height = side.clientHeight * d; }).observe(side);
  let flow = 0, last = performance.now();
  const draw = t => {
    const dt = Math.min(50, Math.max(0, t - last)); last = t;
    const b = sound.tick(t, dt), W = c.width, H = c.height;
    flow += dt * (.00025 + .001 * b[1]); x.clearRect(0, 0, W, H);
    for (let i = 0; i < 8; i++) e[i] += (b[i] - e[i]) * (1 - Math.exp(-dt / (b[i] > e[i] ? 70 : 220)));
    for (let k = 0; k < 6; k++) {
      const q = k / 5, v = e[5 - k], base = H * (.62 + .075 * k), amp = H * (.01 + .18 * v), m = (a, z) => Math.round(a + (z - a) * q);
      x.beginPath(); x.moveTo(0, H);
      for (let i = 0; i <= 60; i++) { const u = i / 60, s = .18 + .82 * u * u; x.lineTo(u * W, base + H * .12 * (1 - u) - s * amp * (1 + Math.sin(u * 5.2 + flow * (3 + k) + k * 1.7)) - s * H * .03 * Math.sin(u * 11 - flow * 5 + k)); }
      x.lineTo(W, H); x.closePath();
      const g = x.createLinearGradient(0, base - H * .2, W * .5, H);
      g.addColorStop(0, `rgba(${m(123, 226)},${m(135, 156)},${m(224, 178)},${.10 + .22 * v})`); g.addColorStop(1, `rgba(${m(92, 226)},${m(104, 156)},${m(194, 178)},.06)`);
      x.fillStyle = g; x.fill();
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
})();

/* SoundCloud: 押したときだけ流す + 最近の曲 */
(() => {
  if (!window.SC) return;
  const el = document.querySelector('.player'), w = SC.Widget(el.querySelector('iframe')), E = SC.Widget.Events;
  const play = el.querySelector('.play'), title = el.querySelector('.t a'), bar = el.querySelector('.bar i'), list = el.querySelector('.tracks');
  const icon = { on: '<path d="M5 4h5v16H5zM14 4h5v16h-5z"/>', off: '<path d="M6 3.5v17l14-8.5z"/>' };
  const FIRST = 2467684521; /* 最初に流す曲: djmix1231。見つからなければ一番新しい曲 */
  let playing = false, ready = false, wish = false, skipTo = 0, id = 0, here = -1, first = -1; /* first: まだ流していないとき、最初に流す曲の番号 */
  const mmss = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const point = i => [...list.querySelectorAll('button')].forEach((b, n) => b.setAttribute('aria-current', n === i));
  const mark = () => first < 0 ? w.getCurrentSoundIndex(point) : point(first);
  const show = s => { title.textContent = s.title; title.href = s.permalink_url; sound.track(s); if (s.id !== id) { id = s.id; songs(); } };
  const now = () => w.getCurrentSound(s => { if (s) show(s); mark(); });
  /* DJミックスのときだけセットリストを出す。曲を押すとその曲の始まりへ飛び、その曲が真ん中へ滑ってくる(手では動かせない) */
  const set = document.querySelector('.set');
  const songsOf = id => (SETS[id] ?? []).map(([t, ...q]) => [t.split(':').reduce((m, v) => m * 60 + +v, 0), ...q]);
  let glide = 0, aim = null;
  const edge = () => { set.classList.toggle('up', set.scrollTop > 2); set.classList.toggle('down', set.scrollTop < set.scrollHeight - set.clientHeight - 2); };
  const center = i => {
    const li = set.children[i], from = set.scrollTop, to = Math.max(0, Math.min(set.scrollHeight - set.clientHeight, li.offsetTop + li.offsetHeight / 2 - set.clientHeight / 2)), me = ++glide, t0 = performance.now();
    const step = t => { if (me !== glide) return; const p = Math.min(1, Math.max(0, t - t0) / 520); set.scrollTop = from + (to - from) * (1 - (1 - p) ** 4); edge(); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  const pick = i => { here = i; [...set.children].forEach((li, n) => li.firstChild.setAttribute('aria-current', n === i)); center(i); };
  const songs = () => {
    here = -1; const list = songsOf(id); set.hidden = !list.length; glide = 0; aim = null;
    set.replaceChildren(...list.map(([t, name, by], i) => {
      const li = document.createElement('li'), b = document.createElement('button'), a = document.createElement('span'), n = document.createElement('span');
      a.textContent = mmss(Math.floor(t) * 1000); n.textContent = name; b.title = by ? `${name} / ${by}` : name; if (by) { const i = document.createElement('small'); i.textContent = by; n.append(' ', i); }
      b.append(a, n); b.onclick = () => { pick(i); aim = { i, until: performance.now() + 4000 }; if (first < 0) { w.seekTo(t * 1000); if (!playing) w.play(); } else { skipTo = t * 1000; start(first); } };
      li.append(b); return li;
    }));
    set.scrollTop = 0; edge();
  };
  const follow = ms => {
    const list = songsOf(id); if (!list.length) return; let i = list.length - 1; while (i > 0 && list[i][0] * 1000 > ms + 300) i--;
    /* 押した直後は、飛び終わるまで前の位置の知らせを無視する */
    if (aim) { if (i !== aim.i && performance.now() < aim.until) return; aim = null; }
    if (i !== here) pick(i);
  };
  const start = i => { first = -1; if (i >= 0) w.skip(i); w.play(); };
  const state = on => { playing = on; play.innerHTML = `<svg viewBox="0 0 24 24">${on ? icon.on : icon.off}</svg>`; play.setAttribute('aria-label', on ? '一時停止' : '再生'); };
  const fill = (tries = 0) => w.getSounds(all => {
    if (!ready) { first = Math.max(0, all.findIndex(s => s.id === FIRST)); ready = true; if (wish) start(first); }
    const five = all.slice(0, 5);
    if (five.some(s => !s.title) && tries < 10) return setTimeout(fill, 500, tries + 1);
    list.replaceChildren(...five.filter(s => s.title).map((s, i) => {
      const li = document.createElement('li'), b = document.createElement('button'), a = document.createElement('span'), d = document.createElement('span');
      a.textContent = s.title; d.textContent = mmss(s.duration); b.append(a, d);
      b.onclick = () => { skipTo = 0; start(i); };
      li.append(b); return li;
    }));
    if (first >= 0 && all[first]?.title) show(all[first]);
    mark();
  });
  /* 音量: 次に開いたときも同じ大きさで始める */
  const vol = el.querySelector('.vol input'), mute = el.querySelector('.mute');
  let before = 70;
  const level = () => { const v = +vol.value; w.setVolume(v); vol.style.setProperty('--v', v + '%'); mute.setAttribute('aria-pressed', v === 0); if (v) before = v; try { localStorage.setItem('volume', v); } catch {} };
  try { const v = localStorage.getItem('volume'); if (v !== null) vol.value = v; } catch {}
  vol.style.setProperty('--v', vol.value + '%');
  vol.oninput = level;
  mute.onclick = () => { vol.value = +vol.value ? 0 : before; level(); };
  w.bind(E.READY, () => { level(); fill(); });
  w.bind(E.PLAY, () => { state(true); now(); });
  w.bind(E.PLAY_PROGRESS, e => { if (skipTo) { const t = skipTo; skipTo = 0; w.seekTo(t); return; } sound.at(e.currentPosition); follow(e.currentPosition); bar.style.transform = `scaleX(${e.relativePosition})`; });
  w.bind(E.PAUSE, () => { state(false); sound.stop(); });
  w.bind(E.FINISH, () => { state(false); sound.stop(); });
  play.onclick = () => { if (!ready) wish = true; else if (playing) w.pause(); else start(first); };
})();

/* 名前: 文字の右端に、並べ替えた色の線を少しだけかける(動かさない) */
(() => {
  const h1 = document.querySelector('h1'), side = document.querySelector('.side'), text = h1.textContent;
  const c = document.createElement('canvas'), x = c.getContext('2d'), src = document.createElement('canvas'), s = src.getContext('2d', { willReadFrequently: true });
  c.setAttribute('aria-hidden', 'true'); c.style.cssText = 'position:absolute;pointer-events:none';
  const hash = v => Math.abs(Math.sin(v) * 43758.5453) % 1;
  /* かける場所: 1文字ごとに2か所 [その文字の上端0〜下端1, 広がり, 長さ] (広がりと長さは文字サイズ比)。開くたびに変わる。上半分と下半分に分けて固まりを防ぐ */
  const R = (a, b) => a + Math.random() * (b - a), ALPHA = .95, seed = R(0, 1000) | 0;
  const spots = [...text].map(() => [0, 1].map(i => [(i + R(.1, .9)) / 2, R(.025, .065), R(.14, .36)]));
  let W, H, em, ink, D = 1, my = 0;

  const strip = document.createElement('canvas'); strip.width = 256; strip.height = 1;
  const g = strip.getContext('2d');
  const dye = () => {
    const l = g.createLinearGradient(0, 0, 256, 0);
    (theme.light ? [[0, '#EDB5C6'], [.22, '#D4809A'], [.55, '#9C8FD0'], [.8, '#8792E4'], [1, '#C6CCF2']]
      : [[0, '#F6CDD9'], [.22, '#E29CB2'], [.55, '#9C8FD0'], [.8, '#6470CC'], [1, '#363D78']]).forEach(a => l.addColorStop(...a)); g.fillStyle = l; g.fillRect(0, 0, 256, 1);
  };

  /* 1文字ずつ描いて、行ごとの文字の区間 [始まり, 終わり, ...] を覚える */
  function build() {
    dye(); c.remove(); h1.style.color = '';
    const box = h1.getBoundingClientRect(), st = getComputedStyle(h1), fs = parseFloat(st.fontSize), pad = fs * .3, d = Math.min(devicePixelRatio, 2);
    const mark = document.createElement('span'); mark.style.cssText = 'display:inline-block;width:0;height:0'; h1.append(mark);
    const base = mark.getBoundingClientRect().bottom - box.top; mark.remove();
    const left = [...text].map((_, i) => { const r = document.createRange(); r.setStart(h1.firstChild, i); r.setEnd(h1.firstChild, i + 1); return r.getBoundingClientRect().left - box.left; });
    const w = side.getBoundingClientRect().right - box.left + 20, h = box.height + pad * 2;
    D = d; em = fs * d; W = c.width = src.width = Math.round(w * d); H = c.height = src.height = Math.round(h * d);
    Object.assign(c.style, { left: '-20px', top: -pad + 'px', width: w + 'px', height: h + 'px' });
    s.font = `${st.fontWeight} ${em}px "Host Grotesk"`; s.fillStyle = st.color;
    const put = i => s.fillText(text[i], (left[i] + 20) * d, (base + pad) * d);
    ink = [...text].map((_, n) => {
      s.clearRect(0, 0, W, H); put(n);
      const a = s.getImageData(0, 0, W, H).data, rows = []; let top = H, bot = 0;
      for (let y = 0; y < H; y++) {
        const r = []; let on = false;
        for (let i = 0; i < W; i++) { const v = a[(y * W + i) * 4 + 3] > 127; if (v !== on) { r.push(i); on = v; } }
        rows.push(r); if (r.length) { top = Math.min(top, y); bot = y; }
      }
      const all = rows.flat(); return { rows, top, bot, x0: Math.min(...all), x1: Math.max(...all), g: 0, to: 0 };
    });
    s.clearRect(0, 0, W, H); [...text].forEach((_, i) => put(i));
    h1.append(c); h1.style.color = 'transparent'; draw();
  }

  function draw() {
    x.clearRect(0, 0, W, H);
    const step = Math.max(1, Math.round(em / 110)), front = [];
    x.globalAlpha = ALPHA;
    ink.forEach(({ rows, top, bot, g }, n) => {
      for (let y = top; y <= bot; y += step) {
        const r = rows[Math.min(H - 1, y + (step >> 1))]; if (!r.length) continue;
        const p = (y - top) / (bot - top), h = (bot - top) / em, i = (y / step | 0) + seed + n * 173, a = hash(i * 127.1);
        let v = 0; for (const [at, size, len] of spots[n]) v = Math.max(v, len * Math.exp(-(((p - at) * h / size) ** 2)));
        /* カーソルに近い文字は、近い高さほど長く崩れる */
        if (g > .01) v += g * (.12 + .75 * Math.exp(-(((y - my) / (em * .2)) ** 2))) * (.25 + .75 * hash((i >> 2) * 91.7));
        const L = em * v * (.15 + .85 * a * a); if (L < 2) continue;
        for (let j = 0; j < r.length; j += 2) {
          const b = r[j + 1], w = (b - r[j]) * Math.min(1, v * 1.4) * (.2 + .6 * hash(i * 311.7));
          x.drawImage(strip, 70, 0, 186, 1, b - 1, y, L * (j === r.length - 2 ? 1 : .45), step); front.push(y, b - w, w);
        }
      }
    });
    x.globalAlpha = 1; x.drawImage(src, 0, 0); x.globalAlpha = ALPHA;
    for (let i = 0; i < front.length; i += 3) x.drawImage(strip, 0, 0, 120, 1, front[i + 1], front[i], front[i + 2], step);
  }

  let moving = false, last = 0;
  const ease = t => {
    const dt = Math.min(50, Math.max(0, t - last)); last = t; let busy = false;
    for (const q of ink) { q.g += (q.to - q.g) * (1 - Math.exp(-dt / (q.to > q.g ? 70 : 220))); if (Math.abs(q.to - q.g) > .004) busy = true; else q.g = q.to; }
    draw(); moving = busy; if (busy) requestAnimationFrame(ease);
  };
  const touch = e => {
    if (!ink) return; const q = c.getBoundingClientRect(), px = (e.clientX - q.left) * D, py = (e.clientY - q.top) * D; let any = false;
    for (const k of ink) { const away = Math.hypot(Math.max(k.x0 - px, 0, px - k.x1), Math.max(k.top - py, 0, py - k.bot)); k.to = e.type === 'pointermove' || e.type === 'pointerdown' ? Math.max(0, 1 - away / (em * .22)) : 0; if (k.to || k.g) any = true; }
    my = py; if (any && !moving) { moving = true; last = performance.now(); requestAnimationFrame(ease); }
  };
  ['pointermove', 'pointerdown', 'pointercancel'].forEach(n => addEventListener(n, touch, { passive: true }));
  addEventListener('pointerup', e => { if (e.pointerType === 'touch') touch(e); }); document.documentElement.addEventListener('pointerleave', touch);

  document.fonts.load('600 100px "Host Grotesk"', text).then(() => {
    build(); addEventListener('theme', build); let w = innerWidth; addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; build(); } });
  });
})();
