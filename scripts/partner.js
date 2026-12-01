/* ==========================================================================
 * partner.js (2026-12-01) — 판매자 앱(Stylepeek Partner) 전용 · 앱 안에서만 동작
 *   · (2026-12-01) 화면에 늘 떠 있던 「판매자 로그인」 버튼은 없앰 — 쇼핑몰 안 「판매자 로그인」 링크를 누르면
 *     쇼핑몰이 { type: "gyeol-partner-login" } 을 보내고, 여기서 로그인 창을 엶(입점 신청 때 만든 이메일·비밀번호)
 *   · 로그인하면 이 폰을 알림 받을 기기로 등록 → 입점 승인·거절, 새 예약, 예약 취소, 판매 알림
 *   · 「관리자 페이지 열기」 → 브라우저로 쇼핑몰 관리자 화면(미용실·스타일·예약 관리)
 *   서버: tryon-marketplace  POST /api/seller/login · POST/DELETE /api/seller/push
 *   토큰(30일)은 앱 저장소(Preferences)에 보관 — 앱을 열 때 15일 아래로 남았으면 서버가 새 30일 토큰을 줌(자동 연장)
 * ========================================================================== */
(function () {
  'use strict';
  var C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  var P = C.Plugins || {};
  var MK = 'https://tryon-marketplace-web.choisunfriend.workers.dev';
  var KEY = 'partner_token', KEY_EMAIL = 'partner_email', KEY_PUSH = 'partner_push_token', KEY_STATUS = 'partner_status';
  var PLATFORM = (C.getPlatform && C.getPlatform()) || 'android';
  var ko = (navigator.language || 'ko').toLowerCase().indexOf('ko') === 0;
  var T = function (k, e) { return ko ? k : e; };

  var state = { token: null, email: '', status: null, pushToken: null };

  function pget(k) { return P.Preferences ? P.Preferences.get({ key: k }).then(function (r) { return (r && r.value) || null; }) : Promise.resolve(null); }
  function pset(k, v) { return P.Preferences ? (v ? P.Preferences.set({ key: k, value: v }) : P.Preferences.remove({ key: k })) : Promise.resolve(); }

  function api(path, method, body, auth) {
    var h = { 'Content-Type': 'application/json', 'X-Gyeol-Lang': ko ? 'ko' : 'en' };
    if (auth && state.token) h.Authorization = 'Bearer ' + state.token;
    return fetch(MK + path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); });
  }

  /* ---------- 푸시 ---------- */
  var pushWired = false;
  function wirePush() {
    var PN = P.PushNotifications;
    if (!PN || pushWired) return;
    pushWired = true;
    try { PN.createChannel({ id: 'partner', name: T('판매자 알림', 'Partner alerts'), importance: 5, visibility: 1 }); } catch (e) {}
    PN.addListener('registration', function (t) {
      state.pushToken = t.value;
      pset(KEY_PUSH, t.value);
      sendPushToken();
    });
    PN.addListener('registrationError', function (e) { console.warn('[partner] push', e); });
    // 알림을 눌러서 앱이 열리면 → 관리자 화면(예약이면 예약 화면)
    // 승인 알림이 오면 「심사 중」 → 승인 상태로
    var onReview = function (d) {
      if (d && d.kind === 'review' && d.decision === 'approve' && state.status === 'pending') { state.status = 'active'; pset(KEY_STATUS, 'active'); render(); }
    };
    PN.addListener('pushNotificationReceived', function (n) { onReview(n && n.data); });
    PN.addListener('pushNotificationActionPerformed', function (a) {
      var d = (a && a.notification && a.notification.data) || {};
      onReview(d);
      openAdmin(d.kind === 'booking' || d.kind === 'booking-cancel' ? '/admin/bookings' : d.kind === 'sale' ? '/admin/settlements' : '/admin');
    });
  }
  function startPush() {
    var PN = P.PushNotifications;
    if (!PN) return;
    wirePush();
    PN.checkPermissions().then(function (p) {
      if (p.receive === 'granted') return p;
      return PN.requestPermissions();
    }).then(function (p) {
      if (p.receive === 'granted') PN.register();
      else toast(T('알림이 꺼져 있어요. 휴대폰 설정에서 Stylepeek Partner 알림을 켜 주세요.', 'Notifications are off. Turn them on in phone settings.'));
    }).catch(function (e) { console.warn('[partner] push perm', e); });
  }
  function sendPushToken() {
    if (!state.token || !state.pushToken) return;
    api('/api/seller/push', 'POST', { token: state.pushToken, platform: PLATFORM }, true).then(function (r) {
      if (r.status === 401) logout(true);   // 토큰 만료 → 다시 로그인
      else if (r.ok && r.data && r.data.token) { state.token = r.data.token; pset(KEY, state.token); }   // 자동 연장(15일 남으면 새 30일)
    }).catch(function () {});
  }

  /* ---------- 로그인 ---------- */
  function login(email, password) {
    return api('/api/seller/login', 'POST', { email: email, password: password }, false).then(function (r) {
      if (!r.ok || !r.data.success || !r.data.token) throw new Error(r.data.error || T('로그인하지 못했어요', "Couldn't sign in"));
      state.token = r.data.token; state.email = email; state.status = r.data.status || 'active';
      return Promise.all([pset(KEY, state.token), pset(KEY_EMAIL, email), pset(KEY_STATUS, state.status)]);
    }).then(function () { startPush(); render(); });
  }
  function logout(expired) {
    var t = state.pushToken;
    var done = function () {
      state.token = null; state.status = null;
      pset(KEY, null); pset(KEY_STATUS, null);
      render();
      if (expired) { toast(T('로그인이 만료되었어요. 다시 로그인해 주세요.', 'Your sign-in expired. Please sign in again.')); openSheet(); }
    };
    if (!expired && t && state.token) api('/api/seller/push', 'DELETE', { token: t }, true).then(done, done);
    else done();
  }
  function openAdmin(path) {
    var url = MK + (path || '/admin') + (ko ? (path && path.indexOf('?') >= 0 ? '&' : '?') + 'lang=ko' : '');
    if (P.Browser) P.Browser.open({ url: url });
    else window.open(url, '_blank');
  }

  /* ---------- 화면 ---------- */
  var sheet;
  function css() {
    if (document.getElementById('partnerCss')) return;
    var s = document.createElement('style'); s.id = 'partnerCss';
    s.textContent =
      '#partnerChip{position:fixed;top:calc(env(safe-area-inset-top,0px) + 8px);right:10px;z-index:9400;padding:7px 12px;border-radius:999px;border:none;' +
      'background:#302D29;color:#fff;font:600 12px/1.2 -apple-system,system-ui,sans-serif;box-shadow:0 3px 10px rgba(0,0,0,.18);}' +
      '#partnerChip.on{background:#C98B4F;}' +
      '#partnerSheet{position:fixed;inset:0;z-index:9600;background:rgba(27,24,22,.55);display:none;align-items:flex-end;justify-content:center;}' +
      '#partnerSheet .ps{width:100%;max-width:460px;background:#FBF8F4;color:#1E1A16;border-radius:18px 18px 0 0;padding:20px 18px calc(env(safe-area-inset-bottom,0px) + 18px);font-family:-apple-system,system-ui,sans-serif;}' +
      '#partnerSheet h3{margin:0 0 4px;font-size:18px;} #partnerSheet p{margin:4px 0 12px;font-size:13px;color:#6E645B;line-height:1.5;}' +
      '#partnerSheet input{width:100%;box-sizing:border-box;height:44px;margin:0 0 8px;padding:0 12px;border:1px solid #E2D6C8;border-radius:10px;font-size:15px;background:#fff;}' +
      '#partnerSheet button{width:100%;height:44px;margin-top:6px;border-radius:10px;border:1px solid #302D29;background:#fff;color:#302D29;font-size:15px;font-weight:600;}' +
      '#partnerSheet button.pri{background:#302D29;color:#fff;} #partnerSheet .err{color:#B3261E;font-size:13px;min-height:18px;}' +
      '#partnerSheet .row{display:flex;gap:8px;} #partnerSheet .row button{flex:1;} #partnerSheet a{color:#8C5A2B;}' +
      '#partnerToast{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 80px);transform:translateX(-50%);z-index:9700;max-width:86%;padding:10px 14px;border-radius:10px;background:rgba(30,25,21,.92);color:#fff;font:13px/1.4 system-ui,sans-serif;display:none;}';
    document.head.appendChild(s);
  }
  function toast(msg) {
    var t = document.getElementById('partnerToast');
    if (!t) { t = document.createElement('div'); t.id = 'partnerToast'; document.body.appendChild(t); }
    t.textContent = msg; t.style.display = 'block';
    clearTimeout(t._h); t._h = setTimeout(function () { t.style.display = 'none'; }, 3500);
  }
  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function render() {
    css();
    if (sheet && sheet.style.display === 'flex') drawSheet();
  }
  function openSheet() {
    css();
    if (!sheet) {
      sheet = document.createElement('div'); sheet.id = 'partnerSheet';
      sheet.addEventListener('click', function (e) { if (e.target === sheet) sheet.style.display = 'none'; });
      document.body.appendChild(sheet);
    }
    drawSheet();
    sheet.style.display = 'flex';
  }
  function drawSheet() {
    if (!state.token) {
      sheet.innerHTML = '<div class="ps"><h3>' + T('판매자 로그인', 'Partner sign-in') + '</h3>' +
        '<p>' + T('입점 신청 때 만든 이메일과 비밀번호로 로그인하세요. 로그인하면 예약·승인 알림을 이 폰으로 받아요.', 'Use the email and password from your partner application. You’ll get booking and approval alerts on this phone.') + '</p>' +
        '<input id="psEmail" type="email" autocomplete="username" placeholder="' + T('이메일', 'Email') + '" value="' + esc(state.email) + '">' +
        '<input id="psPw" type="password" autocomplete="current-password" placeholder="' + T('비밀번호', 'Password') + '">' +
        '<div class="err" id="psErr"></div>' +
        '<button class="pri" id="psLogin" type="button">' + T('로그인', 'Sign in') + '</button>' +
        '<button id="psApply" type="button">' + T('아직 입점 전이에요 — 입점 신청', 'Not a partner yet — apply') + '</button></div>';
      var go = function () {
        var em = sheet.querySelector('#psEmail').value.trim(), pw = sheet.querySelector('#psPw').value;
        var err = sheet.querySelector('#psErr'), btn = sheet.querySelector('#psLogin');
        if (!em || !pw) { err.textContent = T('이메일과 비밀번호를 입력해 주세요', 'Enter your email and password'); return; }
        btn.disabled = true; err.textContent = '';
        login(em, pw).then(function () { toast(T('로그인했어요', 'Signed in')); }, function (e) { err.textContent = e.message; }).then(function () { btn.disabled = false; });
      };
      sheet.querySelector('#psLogin').addEventListener('click', go);
      sheet.querySelector('#psPw').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.target.blur(); go(); } });
      sheet.querySelector('#psApply').addEventListener('click', function () { openAdmin('/seller/apply'); });
    } else {
      var pending = state.status === 'pending';
      sheet.innerHTML = '<div class="ps"><h3>' + esc(state.email) + '</h3>' +
        '<p>' + (pending
          ? T('입점 심사 중이에요. 승인되면 이 폰으로 알림이 와요. 승인 뒤에 관리자 페이지를 쓸 수 있어요.', 'Your application is under review. You’ll get an alert on this phone when it’s approved.')
          : T('예약·예약 취소·승인 알림을 이 폰으로 받고 있어요. 미용실·헤어스타일·예약은 관리자 페이지에서 관리해요.', 'Booking and approval alerts come to this phone. Manage salons, styles and bookings on the admin page.')) + '</p>' +
        (pending ? '' : '<button class="pri" id="psAdmin" type="button">' + T('관리자 페이지 열기', 'Open admin page') + '</button>') +
        '<div class="row"><button id="psPush" type="button">' + T('알림 다시 연결', 'Reconnect alerts') + '</button>' +
        '<button id="psOut" type="button">' + T('로그아웃', 'Sign out') + '</button></div></div>';
      var a = sheet.querySelector('#psAdmin'); if (a) a.addEventListener('click', function () { openAdmin('/admin'); });
      sheet.querySelector('#psPush').addEventListener('click', function () { startPush(); toast(T('알림을 다시 연결했어요', 'Alerts reconnected')); });
      sheet.querySelector('#psOut').addEventListener('click', function () { logout(false); sheet.style.display = 'none'; });
    }
  }

  /* ---------- 쇼핑몰(iframe) 연결 ---------- */
  // 쇼핑몰 iframe 에 「판매자 앱 안」이라고 알려 줌 → 쇼핑몰의 「판매자 로그인」이 이 앱 로그인 창을 엶
  var MK_ORIGIN = new URL(MK).origin;
  function announce(f) {
    try { if (f.contentWindow && String(f.src).indexOf(MK_ORIGIN) === 0) f.contentWindow.postMessage({ type: 'gyeol-partner-app' }, MK_ORIGIN); } catch (e) {}
  }
  function watchFrames() {
    var seen = typeof WeakSet === 'function' ? new WeakSet() : null;
    var scan = function () {
      var fs = document.getElementsByTagName('iframe');
      for (var i = 0; i < fs.length; i++) {
        var f = fs[i];
        if (seen && seen.has(f)) continue;
        if (seen) seen.add(f);
        f.addEventListener('load', function (ev) { var t = ev.currentTarget; announce(t); setTimeout(function () { announce(t); }, 1500); });
        announce(f);
      }
    };
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== MK_ORIGIN) return;
    var d = e.data;
    if (d && typeof d === 'object' && d.type === 'gyeol-partner-login') openSheet();
  });

  /* ---------- 시작 ---------- */
  function boot() {
    Promise.all([pget(KEY), pget(KEY_EMAIL), pget(KEY_PUSH), pget(KEY_STATUS)]).then(function (v) {
      state.token = v[0]; state.email = v[1] || ''; state.pushToken = v[2]; state.status = v[3];
      render();
      watchFrames();
      if (state.token) startPush();   // 등록 → registration 이벤트 → 서버에 다시 알림(만료면 401 → 로그아웃)
    });
  }
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
})();
