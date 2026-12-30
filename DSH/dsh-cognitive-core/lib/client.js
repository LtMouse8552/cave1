// dsh-cognitive-core · 客户端半边
// 三块 UI（槽位名与 dsh-context / dsh-fish-memory 一致）：
//   - settings.section「数字中枢」：只放设置与服务控制，不放仪表盘；
//   - conversation.view「中枢」：会话上方标签行的仪表盘快捷页签（内嵌 iframe）。
window.__ModuleLoader__.load({
  id: 'dsh-cognitive-core',
  factory: (require) => {
    const React = require('react');
    const inject = ['slots'];
    // 中枢仪表盘由宿主半独立服务提供（http://127.0.0.1:3197）
    const DASH = 'http://127.0.0.1:3197';

    const S = {
      page: { display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720, padding: '0 2px', color: 'var(--dsw-alias-label-primary)' },
      card: { border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-3)', borderRadius: 10, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10 },
      info: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 },
      name: { fontWeight: 600, fontSize: 13 },
      meta: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: 1.5 },
      btn: { border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer', font: 'inherit', fontSize: 12, padding: '5px 12px', borderRadius: 6 },
    };

    // ---- 设置页：只放设置与服务控制（不含仪表盘） ----
    function CoreSettings() {
      const [alive, setAlive] = React.useState(null);
      const [loopMsg, setLoopMsg] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      React.useEffect(() => {
        let stop = false;
        const ping = () => fetch(DASH + '/api/core/health', { cache: 'no-store' })
          .then((r) => r.ok).catch(() => false)
          .then((ok) => { if (!stop) setAlive(ok); });
        ping();
        const t = setInterval(ping, 10000);
        return () => { stop = true; clearInterval(t); };
      }, []);
      const runLoop = () => {
        setBusy(true);
        fetch(DASH + '/api/core/loop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
          .then((r) => r.text())
          .then(() => setLoopMsg('已触发一轮运行闭环。'))
          .catch(() => setLoopMsg('触发失败：服务不可达。'))
          .finally(() => setBusy(false));
      };
      return React.createElement('div', { style: S.page },
        React.createElement('p', { style: Object.assign({}, S.meta, { margin: 0 }) },
          'CognitiveCore 总线与五步运行闭环调度。设置页只放服务控制，仪表盘在会话上方「中枢」页签或独立地址打开。'),
        React.createElement('div', { style: S.card },
          React.createElement('div', { style: S.info },
            React.createElement('div', { style: S.name }, '数字中枢服务'),
            React.createElement('div', { style: S.meta },
              alive === null ? '检查中…' : alive
                ? '运行中 · 仪表盘地址 ' + DASH
                : '未启动 —— 中枢插件宿主半未运行或端口 3197 不可达，重启 DeepSeek Harness 后重试。')),
          React.createElement('button', { type: 'button', style: S.btn, disabled: !alive, onClick: () => window.open(DASH + '/', '_blank') }, '打开仪表盘')),
        React.createElement('div', { style: S.card },
          React.createElement('div', { style: S.info },
            React.createElement('div', { style: S.name }, '运行闭环'),
            React.createElement('div', { style: S.meta }, '手动触发一轮五步运行闭环（平时由插件按节奏自动跑）。')),
          React.createElement('button', { type: 'button', style: S.btn, disabled: !alive || busy, onClick: runLoop }, busy ? '触发中…' : '触发一轮'),
          loopMsg && React.createElement('div', { style: S.meta }, loopMsg)));
    }

    // ---- 会话上方页签：内嵌仪表盘 ----
    function CoreDashTab() {
      const [alive, setAlive] = React.useState(null);
      React.useEffect(() => {
        let stop = false;
        const ping = () => fetch(DASH + '/api/core/health', { cache: 'no-store' })
          .then((r) => r.ok).catch(() => false)
          .then((ok) => { if (!stop) setAlive(ok); });
        ping();
        const t = setInterval(ping, 10000);
        return () => { stop = true; clearInterval(t); };
      }, []);
      if (alive === null) return React.createElement('div', { style: { padding: 16, color: 'var(--dsw-alias-label-tertiary)' } }, '正在连接数字中枢…');
      if (!alive) {
        return React.createElement('div', { style: { padding: 16, lineHeight: 1.8 } },
          React.createElement('div', null, '数字中枢服务未启动。'),
          React.createElement('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 13 } },
            '中枢插件宿主半未运行或端口 3197 不可达。重启 DeepSeek Harness 后重试。'));
      }
      return React.createElement('iframe', {
        src: DASH + '/',
        style: { width: '100%', height: 'calc(100vh - 130px)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 10 },
        title: '数字中枢仪表盘',
      });
    }

    function apply(ctx) {
      const slots = ctx.get('slots');
      if (slots === undefined) return;
      // 设置左侧栏「数字中枢」：仅设置
      slots.inject('settings.section', () =>
        slots.register(
          { name: 'settings.section', id: 'dsh-cognitive-core', order: 56, label: '数字中枢' },
          () => React.createElement(CoreSettings, null),
        ));
      // 会话上方标签行「中枢」：仪表盘快捷入口
      slots.inject('conversation.view', () =>
        slots.register(
          { name: 'conversation.view', id: 'core-dash', order: 31, label: '中枢' },
          () => React.createElement(CoreDashTab, null),
        ));
    }

    return { inject, apply };
  },
});
