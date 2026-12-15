/* ==========================================================================
 * native-agent-link.js (2026-12-15 · stylepeek-ios 에서 가져옴) — 판매자 앱도 AI 에이전트 링크로 열리면 앱 안 페이지로 넘김
 *   들어오는 주소 두 가지:
 *     https://choisunfriend.github.io/open/?tryon=…&outfits=…&hair=…   (앱 링크 · 확인되면 OS 가 바로 앱을 엶)
 *     com.ylcompany.stylepeek://open?tryon=…&outfits=…&hair=…          (열기 페이지의 「앱에서 보기」 버튼)
 *   → 앱 안 index.html?from=agent&… 로 다시 열면 haircut-helper-app 의 61-agent-link.js 가 옷·헤어를 입힘
 *   · 앱이 꺼져 있다 열린 경우(getLaunchUrl)도 처리 — 같은 링크로 두 번 다시 열지 않게 기억(sessionStorage)
 *   · 앱 잠금(native-lock.js)이 떠 있으면 풀린 뒤에 다시 엶 — 잠금이 두 번 걸리지 않게 (2026-12-06)
 *   · OAuth 돌아오기(com.ylcompany.stylepeek://oauth)는 native-auth.js 가 처리 — 여기선 건드리지 않음
 * ========================================================================== */
(function () {
  'use strict';
  var P = (window.Capacitor && window.Capacitor.Plugins) || {};
  if (!P.App) return;
  var KEY = 'gyeol.agentLinkDone', ALLOWED = ['tryon', 'mt', 'dt', 'outfits', 'hair', 'product', 'salon', 'style'];

  function paramsFrom(url) {
    url = String(url || '');
    var q = null;
    try {
      var m = /^com\.ylcompany\.stylepeek(\.partner)?:\/\/open/.exec(url);   // 손님 앱 주소·판매자 앱 주소 둘 다
      if (m) {
        q = new URL(url.replace(/^com\.ylcompany\.stylepeek(\.partner)?:\/\//, 'https://x/')).searchParams;
      } else {
        var u = new URL(url);
        if (u.hostname === 'choisunfriend.github.io' && /^\/open(\/|$)/.test(u.pathname)) q = u.searchParams;
      }
    } catch (e) { return null; }
    if (!q) return null;
    var out = new URLSearchParams({ from: 'agent' }), any = false;
    ALLOWED.forEach(function (k) {
      var v = q.get(k);
      if (v && /^[A-Za-z0-9_,-]{1,300}$/.test(v)) { out.set(k, v); any = true; }
    });
    return any ? out : null;
  }

  // 앱 잠금 화면(native-lock.js #gyeolLock)이 떠 있는지 — 떠 있으면 풀린 뒤에 다시 열어야 잠금이 두 번 안 걸림
  function lockShown() {
    var el = document.getElementById('gyeolLock');
    return !!(el && el.style.display !== 'none');
  }

  function handle(url) {
    var q = paramsFrom(url);
    if (!q) return;
    try { if (sessionStorage.getItem(KEY) === url) return; sessionStorage.setItem(KEY, url); } catch (e) {}
    // 앱 안 페이지를 다시 엶 — index.html 의 첫 스크립트가 from=agent 를 보고 첫 안내·카메라를 건너뜀
    // 잠금 화면이 있으면 풀릴 때까지 기다림(최대 10분) → 다시 연 페이지는 native-lock 이 '방금 풂'으로 보고 넘어감
    var t0 = Date.now();
    (function go() {
      if (lockShown() && Date.now() - t0 < 10 * 60 * 1000) return setTimeout(go, 300);
      location.replace('index.html?' + q.toString());
    }());
  }

  P.App.addListener('appUrlOpen', function (ev) { handle(ev && ev.url); });
  if (typeof P.App.getLaunchUrl === 'function') {
    P.App.getLaunchUrl().then(function (r) { if (r && r.url) handle(r.url); }).catch(function () {});
  }
})();
