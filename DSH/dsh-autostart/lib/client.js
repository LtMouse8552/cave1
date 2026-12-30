// dsh-autostart · 客户端半边（DSH 设置左侧栏一项「自启动管理」）
// 设置页只放设置与状态：四个启动项的就位状态 + 立即确保按钮。
// 状态来自宿主半的轻量接口 http://127.0.0.1:3196（GET /api/status、POST /api/ensure）。
window.__ModuleLoader__.load({
  id: 'dsh-autostart',
  factory: (require) => {
    const React = require('react');
    const inject = ['slots'];
    const API = 'http://127.0.0.1:3196';

    const S = {
      page: { display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720, padding: '0 2px', color: 'var(--dsw-alias-label-primary)' },
      card: { border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-3)', borderRadius: 10, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10 },
      info: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 },
      name: { fontWeight: 600, fontSize: 13 },
      meta: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: 1.5 },
      btn: { border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer', font: 'inherit', fontSize: 12, padding: '5px 12px', borderRadius: 6, flex: 'none' },
      state: { fontSize: 12, fontWeight: 600, flex: 'none' },
      dot: { width: 8, height: 8, borderRadius: '50%', flex: 'none' },
      // 滑块开关（button 实现，保留键盘可用性）
      switchTrack: { position: 'relative', width: 40, height: 22, borderRadius: 11, border: 'none', padding: 0, cursor: 'pointer', flex: 'none', transition: 'background .15s' },
      switchKnob: { position: 'absolute', top: 2, width: 18, height: 18, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.3)', transition: 'left .15s' },
    };
    // 启动项状态 → 展示文案与颜色
    const STATE_META = {
      ready: { text: '已就位', color: 'var(--dsw-alias-state-success, #23a55a)' },
      missing: { text: '未创建', color: 'var(--dsw-alias-state-warning, #d29922)' },
      foreign: { text: '非本插件托管', color: 'var(--dsw-alias-state-warning, #d29922)' },
      disabled: { text: '已停用', color: 'var(--dsw-alias-label-tertiary)' },
      unknown: { text: '未知', color: 'var(--dsw-alias-label-tertiary)' },
    };

    /** 滑块开关：track + knob，点击即切换。 */
    function Switch({ checked, disabled, onChange }) {
      return React.createElement('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked,
        disabled,
        style: Object.assign({}, S.switchTrack, { background: checked ? 'var(--dsw-alias-state-success, #23a55a)' : 'var(--dsw-alias-label-tertiary, #8a8f98)' }),
        onClick: () => onChange(!checked),
      },
        React.createElement('span', { style: Object.assign({}, S.switchKnob, { left: checked ? 20 : 2 }) }));
    }

    function AutostartSettings() {
      // 不等接口：先按静态清单直接渲染，接口可达后再覆盖为真实状态。
      const [data, setData] = React.useState({
        startupDir: '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup',
        entries: [
          { key: 'dsh', file: 'dsh-app-autostart.bat', label: 'DeepSeek Harness 本体', state: 'unknown' },
          { key: 'snowluma', file: 'snowluma-autostart.bat', label: 'SnowLuma', state: 'unknown' },
          { key: 'qqBridge', file: 'qq-bridge-autostart.bat', label: 'qq-bridge', state: 'unknown' },
          { key: 'astrBot', file: 'astrbot-autostart.bat', label: 'AstrBot', state: 'unknown' },
        ],
        services: [
          { key: 'snowluma', label: 'SnowLuma 桌宠', url: 'http://127.0.0.1:5090', alive: false },
          { key: 'astrbot', label: 'AstrBot WebUI', url: 'http://127.0.0.1:6185', alive: false },
          { key: 'qqBridge', label: 'qq-bridge（OneBot API）', url: 'http://127.0.0.1:3000', alive: false },
        ],
      });
      const [msg, setMsg] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [apiOk, setApiOk] = React.useState(null);
      const load = React.useCallback(() => {
        fetch(API + '/api/status', { cache: 'no-store' })
          .then((r) => r.json())
          .then((d) => { if (d.ok) { setData(d); setApiOk(true); } else setApiOk(false); })
          .catch(() => setApiOk(false));
      }, []);
      React.useEffect(load, [load]);
      const ensure = () => {
        setBusy(true);
        fetch(API + '/api/ensure', { method: 'POST' })
          .then((r) => r.json())
          .then((d) => setMsg(d.ok ? '已重新确保全部启动项。' : '执行失败：' + (d.error ?? '')))
          .catch(() => setMsg('执行失败：服务不可达。'))
          .finally(() => { setBusy(false); load(); });
      };
      const toggle = (key, enabled) => {
        setBusy(true);
        fetch(API + '/api/toggle', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ key, enabled }),
        })
          .then((r) => r.json())
          .then((d) => setMsg(d.ok ? (enabled ? '已启用。' : '已停用，启动项已从启动文件夹移除。') : '执行失败：' + (d.error ?? '')))
          .catch(() => setMsg('执行失败：服务不可达。'))
          .finally(() => { setBusy(false); load(); });
      };
      return React.createElement('div', { style: S.page },
        React.createElement('p', { style: Object.assign({}, S.meta, { margin: 0 }) },
          '开机自启动管理：确保 Windows「启动」文件夹里的启动项就位（' + data.startupDir + '）。可用每项的「启用 / 停用」自由选择哪个功能开机自启；停用会移除由本插件托管的启动项，手写的启动项不会被改动。路径在宿主配置文件里改。'),
        apiOk === false && React.createElement('div', { style: Object.assign({}, S.meta, { color: 'var(--dsw-alias-state-warning, #d29922)' }) },
          '状态服务（端口 3196）未连上 —— 以下状态是静态清单，重启 DeepSeek Harness 后会显示实时状态。'),
        data.entries.map((e) => {
          const st = STATE_META[e.state] ?? STATE_META.unknown;
          const enabled = e.enabled !== false;
          return React.createElement('div', { style: S.card, key: e.key },
            React.createElement('div', { style: S.info },
              React.createElement('div', { style: S.name }, e.label),
              React.createElement('div', { style: S.meta }, e.file)),
            React.createElement('span', { style: Object.assign({}, S.state, { color: st.color }) },
              enabled ? st.text : STATE_META.disabled.text),
            React.createElement(Switch, {
              checked: enabled, disabled: busy,
              onChange: (v) => toggle(e.key, v),
            }));
        }),
        React.createElement('div', { style: S.card },
          React.createElement('div', { style: S.info },
            React.createElement('div', { style: S.name }, '立即确保'),
            React.createElement('div', { style: S.meta }, '按当前配置重写一遍由本插件托管的启动项（幂等，重复执行无副作用）。')),
          React.createElement('button', { type: 'button', style: S.btn, disabled: busy, onClick: ensure }, busy ? '执行中…' : '立即确保'),
          msg && React.createElement('div', { style: S.meta }, msg)),
        // 随动服务：运行状态 + 网页端跳转
        React.createElement('div', { style: Object.assign({}, S.name, { marginTop: 4 }) }, '随动服务'),
        (data.services ?? []).map((s) =>
          React.createElement('div', { style: S.card, key: s.key },
            React.createElement('span', { style: Object.assign({}, S.dot, { background: s.alive ? 'var(--dsw-alias-state-success, #23a55a)' : 'var(--dsw-alias-label-tertiary)' }) }),
            React.createElement('div', { style: S.info },
              React.createElement('div', { style: S.name }, s.label),
              React.createElement('div', { style: S.meta }, s.url)),
            React.createElement('span', { style: Object.assign({}, S.state, { color: s.alive ? 'var(--dsw-alias-state-success, #23a55a)' : 'var(--dsw-alias-label-tertiary)' }) }, s.alive ? '运行中' : '未运行'),
            React.createElement('button', {
              type: 'button', style: S.btn, disabled: !s.alive,
              onClick: () => window.open(s.url, '_blank'),
            }, '打开网页端'))));
    }

    function apply(ctx) {
      const slots = ctx.get('slots');
      if (slots === undefined) return;
      slots.inject('settings.section', () =>
        slots.register(
          { name: 'settings.section', id: 'dsh-autostart', order: 57, label: '自启动管理' },
          () => React.createElement(AutostartSettings, null),
        ));
    }

    return { inject, apply };
  },
});
