/** 仪表盘页面：统计卡片 + 星图力导向图（canvas，零依赖）；配色跟随宿主明暗主题 */
export const dashboardHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="utf-8"><title>心智中枢 · 记忆仪表盘</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  :root {
    --bg:#f7f8fa; --panel:#ffffff; --line:#e5e6eb; --fg:#1f2329; --dim:#8f959e;
    --hot:#f78166; --warm:#d29922; --cold:#4d6bfe; --accent:#23a55a;
    --brand:#4d6bfe; --shadow:0 1px 3px rgba(31,35,41,.06);
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#1c1e24; --panel:#24262c; --line:#3a3d45; --fg:#e8eaed; --dim:#9aa0a6;
            --shadow:0 1px 3px rgba(0,0,0,.3); }
  }
  * { box-sizing:border-box; margin:0; }
  body { background:var(--bg); color:var(--fg); font:14px/1.5 -apple-system,"Segoe UI",system-ui,sans-serif; padding:20px 24px; }
  .head { display:flex; align-items:baseline; justify-content:space-between; margin-bottom:16px; }
  h1 { font-size:17px; font-weight:600; } .sub { color:var(--dim); font-size:12px; }
  .cards { display:grid; grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:12px; margin-bottom:16px; }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:14px 16px; box-shadow:var(--shadow); }
  .card .num { font-size:24px; font-weight:600; letter-spacing:-.5px; }
  .card .lbl { color:var(--dim); font-size:12px; margin-top:2px; }
  .hot{color:var(--hot)} .warm{color:var(--warm)} .cold{color:var(--cold)} .accent{color:var(--accent)}
  .panel { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:14px 16px; box-shadow:var(--shadow); }
  .panel .ptitle { font-size:13px; font-weight:600; margin-bottom:10px; }
  #map { width:100%; height:64vh; display:block; cursor:grab; }
  .legend { display:flex; gap:16px; color:var(--dim); font-size:12px; margin-top:10px; flex-wrap:wrap; }
  .legend i { display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:4px; vertical-align:-1px; }
  .tip { position:fixed; pointer-events:none; background:var(--panel); border:1px solid var(--line);
         border-radius:8px; padding:6px 10px; font-size:12px; display:none; max-width:320px; z-index:9;
         box-shadow:0 4px 16px rgba(0,0,0,.12); }
</style>
</head>
<body>
<div class="head"><h1>心智中枢 · 记忆仪表盘</h1><span class="sub">每 5s 自动刷新</span></div>
<div class="sub" style="margin-bottom:14px">记忆框架（海马体）· 星图（突触网络）· 记忆库（热/温/冷）—— 数据来自记忆网关</div>
<div class="cards">
  <div class="card"><div class="num" id="n-total">–</div><div class="lbl">记忆总数</div></div>
  <div class="card"><div class="num hot" id="n-hot">–</div><div class="lbl">热存储（≤7天）</div></div>
  <div class="card"><div class="num warm" id="n-warm">–</div><div class="lbl">温存储（长期）</div></div>
  <div class="card"><div class="num cold" id="n-cold">–</div><div class="lbl">冷存储（归档）</div></div>
  <div class="card"><div class="num accent" id="n-nodes">–</div><div class="lbl">星图节点</div></div>
  <div class="card"><div class="num accent" id="n-edges">–</div><div class="lbl">星图关联边</div></div>
  <div class="card"><div class="num" id="n-acts">–</div><div class="lbl">检索 / 写入次数</div></div>
  <div class="card"><div class="num" id="n-uptime">–</div><div class="lbl">运行分钟</div></div>
</div>
<div class="panel">
  <div class="ptitle">星图 · 突触网络</div>
  <canvas id="map"></canvas>
  <div class="legend">
    <span><i style="background:#f78166"></i>实体节点</span>
    <span><i style="background:#d29922"></i>事件节点</span>
    <span><i style="background:#4d6bfe"></i>概念节点</span>
    <span><i style="background:var(--line)"></i>关联边（亮=强关联）</span>
    <span style="margin-left:auto">拖拽移动 · 滚轮缩放 · 悬停查看</span>
  </div>
</div>
<div class="tip" id="tip"></div>
<script>
const $ = (id) => document.getElementById(id);
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const colorOf = { entity:'#f78166', event:'#d29922', concept:'#4d6bfe' };
const labelColor = dark ? '#e8eaed' : '#3a3f47';

async function refresh() {
  try {
    const s = await (await fetch('/api/stats')).json();
    if (s.ok) {
      $('n-total').textContent = s.memory.total;
      $('n-hot').textContent = s.memory.hot;
      $('n-warm').textContent = s.memory.warm;
      $('n-cold').textContent = s.memory.cold;
      $('n-nodes').textContent = s.starmap.nodes;
      $('n-edges').textContent = s.starmap.edges;
      $('n-acts').textContent = s.activity.recallCalls + ' / ' + s.activity.writeCalls;
      $('n-uptime').textContent = s.uptimeMin;
    }
    const m = await (await fetch('/api/starmap')).json();
    if (m.ok) graph.load(m.nodes, m.edges);
  } catch (e) { /* 服务未就绪时静默 */ }
}

// ---------- 力导向星图 ----------
const graph = (() => {
  const canvas = $('map'), ctx = canvas.getContext('2d'), tip = $('tip');
  let nodes = [], edges = [], W = 0, H = 0, dpr = devicePixelRatio || 1;
  let vx = 0, vy = 0, scale = 1, drag = null, dragged = false;

  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', resize); resize();

  // 简单物理：斥力 + 边弹簧 + 中心引力，阻尼收敛
  function step() {
    const rep = 2600 / scale;
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      let dx = a.x - b.x, dy = a.y - b.y;
      let d2 = dx * dx + dy * dy || 0.01, d = Math.sqrt(d2);
      const f = rep / d2;
      dx = dx / d * f; dy = dy / d * f;
      a.x += dx * 0.5; a.y += dy * 0.5; b.x -= dx * 0.5; b.y -= dy * 0.5;
    }
    for (const e of edges) {
      const a = nodes[e._s], b = nodes[e._t];
      if (!a || !b) continue;
      let dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const want = 120;
      const f = (d - want) * 0.02 * e.strength;
      dx = dx / d * f; dy = dy / d * f;
      a.x += dx; a.y += dy; b.x -= dx; b.y -= dy;
    }
    for (const n of nodes) {
      n.x += (W / 2 - n.x) * 0.002; n.y += (H / 2 - n.y) * 0.002;
    }
  }

  function toScreen(n) { return [vx + n.x * scale, vy + n.y * scale]; }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    for (const e of edges) {
      const a = nodes[e._s], b = nodes[e._t];
      if (!a || !b) continue;
      const [x1, y1] = toScreen(a), [x2, y2] = toScreen(b);
      ctx.strokeStyle = dark ? 'rgba(154,160,166,' + (0.15 + e.strength * 0.6) + ')'
                             : 'rgba(120,126,134,' + (0.18 + e.strength * 0.55) + ')';
      ctx.lineWidth = 1 + e.strength * 2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    for (const n of nodes) {
      const [x, y] = toScreen(n);
      const r = 5 + Math.min(12, n.weight * 14 + n.degree * 1.2);
      n._r = r; n._sx = x; n._sy = y;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = colorOf[n.type] || '#9aa0a6';
      ctx.globalAlpha = 0.35 + Math.min(0.65, n.activation + n.weight);
      ctx.fill(); ctx.globalAlpha = 1;
      if (scale > 0.8 || n.degree > 1) {
        ctx.fillStyle = labelColor; ctx.font = '11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(n.label.slice(0, 12), x, y - r - 4);
      }
    }
  }
  function loop() { if (nodes.length) step(); draw(); requestAnimationFrame(loop); }
  loop();

  canvas.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, vx, vy }; dragged = false; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = (e) => {
    if (drag) {
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3) dragged = true;
      vx = drag.vx + (e.clientX - drag.x); vy = drag.vy + (e.clientY - drag.y);
    } else {
      const hit = pick(e);
      if (hit) {
        tip.style.display = 'block';
        tip.style.left = e.clientX + 12 + 'px'; tip.style.top = e.clientY + 12 + 'px';
        tip.innerHTML = '<b>' + hit.label + '</b><br>' + hit.type + ' · 度 ' + hit.degree +
          ' · 激活 ' + hit.activation.toFixed(2) + ' · 权重 ' + hit.weight.toFixed(2);
      } else tip.style.display = 'none';
    }
  };
  canvas.onpointerup = () => { drag = null; };
  canvas.onwheel = (e) => {
    e.preventDefault();
    const f = e.deltaY < 0 ? 1.15 : 0.87;
    const mx = e.offsetX, my = e.offsetY;
    vx = mx - (mx - vx) * f; vy = my - (my - vy) * f; scale *= f;
  };
  function pick(e) {
    for (const n of nodes) {
      const dx = e.offsetX - n._sx, dy = e.offsetY - n._sy;
      if (dx * dx + dy * dy <= (n._r + 4) ** 2) return n;
    }
  }

  return {
    load(ns, es) {
      // 增量合并：已有节点保留物理位置，新节点随机落点
      const old = new Map(nodes.map((n) => [n.id, n]));
      nodes = ns.map((n) => {
        const o = old.get(n.id);
        return o ? Object.assign(o, n)
          : { ...n, x: W / 2 + (Math.random() - 0.5) * W * 0.8, y: H / 2 + (Math.random() - 0.5) * H * 0.8 };
      });
      const idx = new Map(nodes.map((n, i) => [n.id, i]));
      edges = es.map((e) => ({ ...e, _s: idx.get(e.from), _t: idx.get(e.to) }))
        .filter((e) => e._s != null && e._t != null);
    },
  };
})();

refresh(); setInterval(refresh, 5000);
</script>
</body>
</html>`;
