/** 数字中枢仪表盘页面：器官拓扑 + 状态 + 链路度量 + 事件流；配色跟随宿主明暗主题 */
export const coreDashboardHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="utf-8"><title>数字中枢 · Cognitive Core</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  :root {
    --bg:#f7f8fa; --panel:#ffffff; --line:#e5e6eb; --fg:#1f2329; --dim:#8f959e;
    --ok:#23a55a; --warn:#d29922; --miss:#e5484d; --brand:#4d6bfe;
    --wire-on:rgba(35,165,90,.45); --wire-off:rgba(140,146,158,.2);
    --shadow:0 1px 3px rgba(31,35,41,.06);
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#1c1e24; --panel:#24262c; --line:#3a3d45; --fg:#e8eaed; --dim:#9aa0a6;
            --ok:#7ee787; --shadow:0 1px 3px rgba(0,0,0,.3); }
  }
  * { box-sizing:border-box; margin:0; }
  body { background:var(--bg); color:var(--fg); font:14px/1.5 -apple-system,"Segoe UI",system-ui,sans-serif; padding:20px 24px; }
  .head { display:flex; align-items:baseline; justify-content:space-between; margin-bottom:4px; }
  h1 { font-size:17px; font-weight:600; } .sub { color:var(--dim); font-size:12px; margin-bottom:16px; }
  .grid { display:grid; grid-template-columns: 1fr 1fr; gap:14px; }
  @media (max-width: 860px) { .grid { grid-template-columns: 1fr; } }
  .panel { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:14px 16px; box-shadow:var(--shadow); }
  .panel h2 { font-size:13px; font-weight:600; margin-bottom:10px; }
  /* 器官拓扑 */
  #topo { position:relative; height:300px; }
  .organ { position:absolute; transform:translate(-50%,-50%); text-align:center; }
  .organ .dot { width:52px; height:52px; border-radius:50%; margin:0 auto 4px; display:flex; align-items:center;
    justify-content:center; font-size:16px; font-weight:600; color:var(--dim);
    border:2px solid var(--line); background:var(--panel); transition:.3s; }
  .organ.on .dot { border-color:var(--ok); color:var(--ok); box-shadow:0 0 12px rgba(35,165,90,.25); }
  .organ.off .dot { opacity:.4; }
  .organ .name { font-size:11px; } .organ .role { font-size:10px; color:var(--dim); }
  .hub { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:76px; height:76px; border-radius:50%;
    background:radial-gradient(circle, rgba(77,107,254,.16), var(--panel)); border:2px solid var(--brand);
    display:flex; flex-direction:column; align-items:center; justify-content:center; font-size:10px; color:var(--dim); }
  .hub .b { font-size:12px; font-weight:600; color:var(--brand); }
  svg.wires { position:absolute; inset:0; }
  /* 状态卡 */
  .stats { display:flex; flex-direction:column; gap:8px; }
  .stat { display:flex; justify-content:space-between; border-bottom:1px dashed var(--line); padding-bottom:6px; }
  .stat .k { color:var(--dim); font-size:12px; } .stat .v { font-weight:600; }
  .ok{color:var(--ok)} .warn{color:var(--warn)} .miss{color:var(--miss)}
  /* 度量表 */
  table { width:100%; border-collapse:collapse; font-size:12px; }
  td,th { padding:5px 6px; border-bottom:1px solid var(--line); text-align:right; }
  th { color:var(--dim); font-weight:500; }
  td:first-child,th:first-child { text-align:left; color:var(--dim); }
  /* 事件流 */
  #feed { height:180px; overflow-y:auto; font-size:12px; font-family:Consolas,monospace; }
  #feed div { padding:3px 0; border-bottom:1px dashed var(--line); color:var(--dim); }
  #feed .e { color:var(--ok); } #feed .t { color:var(--brand); margin-right:6px; }
  /* 闭环测试器 */
  .row { display:flex; gap:8px; margin-top:12px; }
  input { flex:1; background:var(--bg); border:1px solid var(--line); color:var(--fg); border-radius:8px; padding:7px 10px; font:inherit; font-size:13px; }
  input:focus { outline:none; border-color:var(--brand); }
  button { background:var(--brand); color:#fff; border:0; border-radius:8px; padding:7px 14px; cursor:pointer; font:inherit; font-size:13px; }
  button:hover { filter:brightness(1.1); }
  #loopOut { margin-top:8px; font-size:12px; color:var(--dim); max-height:110px; overflow-y:auto; line-height:1.7; }
</style>
</head>
<body>
<div class="head"><h1>数字中枢 · Cognitive Core</h1><span class="sub">每 3s 自动刷新</span></div>
<div class="sub">总线调度 · 五步闭环 · 器官联通 —— 数据来自中枢总线</div>
<div class="grid">
  <div class="panel"><h2>器官拓扑</h2><div id="topo"></div></div>
  <div class="panel"><h2>中枢状态</h2>
    <div class="stats">
      <div class="stat"><span class="k">记忆系统</span><span class="v" id="s-mem">–</span></div>
      <div class="stat"><span class="k">在线器官</span><span class="v" id="s-organs">–</span></div>
      <div class="stat"><span class="k">缺失角色</span><span class="v" id="s-missing">–</span></div>
      <div class="stat"><span class="k">检索 / 写入</span><span class="v" id="s-acts">–</span></div>
      <div class="stat"><span class="k">最近巩固</span><span class="v" id="s-consol">–</span></div>
      <div class="stat"><span class="k">运行时长</span><span class="v" id="s-up">–</span></div>
    </div>
    <div class="row"><input id="q" placeholder="输入一条消息，跑一次五步闭环…" /><button id="run">运行闭环</button></div>
    <div id="loopOut"></div>
  </div>
  <div class="panel"><h2>链路度量（对话 ↔ 记忆 ↔ 星图）</h2><table id="metrics"><thead><tr><th>采样点</th><th>次数</th><th>p50</th><th>p95</th></tr></thead><tbody></tbody></table></div>
  <div class="panel"><h2>总线事件流</h2><div id="feed"></div></div>
</div>
<script>
const $ = (id) => document.getElementById(id);
const ROLE_META = {
  sense:    { mark:'感', label:'感知' },
  impulse:  { mark:'驱', label:'内驱力' },
  mood:     { mark:'情', label:'情绪' },
  body:     { mark:'达', label:'表达' },
  motion:   { mark:'技', label:'技能' },
  brain:    { mark:'智', label:'大脑' },
};
// 器官在拓扑里的角度（围绕中枢一圈）
const ORGAN_ORDER = ['sense','mood','brain','impulse','body','motion'];

async function refresh() {
  try {
    const s = await (await fetch('/api/core/health')).json();
    if (!s.ok) return;
    $('s-mem').textContent = s.memoryReady ? '就绪' : '未就绪';
    $('s-mem').className = 'v ' + (s.memoryReady ? 'ok' : 'miss');
    $('s-organs').textContent = s.organs.map((o) => o.name).join(', ') || '无';
    $('s-missing').textContent = s.missingRoles.length ? s.missingRoles.map((r) => ROLE_META[r]?.label ?? r).join(', ') : '无';
    $('s-missing').className = 'v ' + (s.missingRoles.length ? 'warn' : 'ok');
    drawTopo(s);
    const st = await (await fetch('/api/core/stats')).json();
    if (st.ok) {
      $('s-acts').textContent = st.activity.recallCalls + ' / ' + st.activity.writeCalls;
      $('s-consol').textContent = st.activity.lastConsolidate ? new Date(st.activity.lastConsolidate).toLocaleTimeString() : '尚未';
      $('s-up').textContent = Math.round(st.uptimeMin) + ' 分钟';
      const tb = $('metrics').querySelector('tbody');
      tb.innerHTML = Object.entries(st.pipeline ?? {}).map(([k, v]) =>
        '<tr><td>' + k + '</td><td>' + v.count + '</td><td>' + v.p50 + 'ms</td><td>' + v.p95 + 'ms</td></tr>').join('') || '<tr><td colspan=4>暂无采样</td></tr>';
      const feed = (st.events ?? []).slice().reverse().map((e) =>
        '<div><span class="t">' + new Date(e.at).toLocaleTimeString() + '</span><span class="e">' + e.event + '</span> ' + (e.detail ?? '') + '</div>').join('');
      $('feed').innerHTML = feed || '<div>暂无事件</div>';
    }
  } catch (e) { /* 中枢未就绪 */ }
}

function drawTopo(s) {
  const topo = $('topo');
  const W = topo.clientWidth, H = topo.clientHeight;
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 48;
  const roles = ORGAN_ORDER;
  const onByRole = {}; s.organs.forEach((o) => { onByRole[o.role] = o; });
  let html = '<svg class="wires">';
  roles.forEach((role, i) => {
    const a = (i / roles.length) * Math.PI * 2 - Math.PI / 2;
    html += '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + R * Math.cos(a)) + '" y2="' + (cy + R * Math.sin(a)) +
      '" stroke="' + (onByRole[role] ? 'var(--wire-on)' : 'var(--wire-off)') + '" stroke-width="2"' +
      (onByRole[role] ? '' : ' stroke-dasharray="4 4"') + '/>';
  });
  html += '</svg><div class="hub"><span class="b">中枢</span><span>Core</span></div>';
  roles.forEach((role, i) => {
    const a = (i / roles.length) * Math.PI * 2 - Math.PI / 2;
    const organ = onByRole[role];
    const meta = ROLE_META[role];
    html += '<div class="organ ' + (organ ? 'on' : 'off') + '" style="left:' + (cx + R * Math.cos(a)) + 'px;top:' + (cy + R * Math.sin(a)) + 'px">' +
      '<div class="dot">' + meta.mark + '</div><div class="name">' + (organ ? organ.name : '（待接入）') + '</div>' +
      '<div class="role">' + meta.label + '</div></div>';
  });
  topo.innerHTML = html;
}

$('run').onclick = async () => {
  const text = $('q').value.trim();
  if (!text) return;
  $('loopOut').textContent = '运行中…';
  try {
    const r = await (await fetch('/api/core/loop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })).json();
    if (!r.ok) { $('loopOut').textContent = '失败: ' + (r.error ?? ''); return; }
    $('loopOut').innerHTML =
      '心情基线: ' + (r.mood ? r.mood.label + ' (' + r.mood.valence.toFixed(2) + ')' : '中性') + '<br>' +
      '想起 ' + r.memories.length + ' 条:<br>' + r.memories.slice(0, 3).map((m) => '　· ' + m.content.slice(0, 40) + ' <span style="color:var(--dim)">act=' + m.activation.toFixed(2) + '</span>').join('<br>') +
      '<br>已沉淀: ' + (r.wrote ? r.wrote.slice(-10) : '（显著性门控判定为琐事，淡痕处理）');
  } catch (e) { $('loopOut').textContent = '请求失败: ' + e.message; }
};

refresh(); setInterval(refresh, 3000);
</script>
</body>
</html>`;
