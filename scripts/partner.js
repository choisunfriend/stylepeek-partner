/* ==========================================================================
 * partner.js — 판매자 앱(Stylepeek Partner) 전용 · 앱 안에서만 동작
 *
 * (2026-12-02) 판매자 첫 화면(홈) — 앱을 열면 손님 화면 대신 판매자 홈이 먼저 나옴
 *   · 로그인 전: 판매자 로그인 · 입점 신청
 *   · 로그인 후: 알림 상태 · 업종별 기능
 *       미용실 — 헤어스타일 등록하기(촬영 → 3D → 「미용실에 올리기」)
 *       공통 — 관리자 페이지로 이동(앱 로그인으로 자동 로그인 · 예약·주문·상품·정산은 그 안 메뉴) · 푸시 다시 연결 · 로그아웃
 *       (업종은 로그인 때 서버가 kinds{salon,shop} 로 알려 줌 · 아직 등록한 매장이 없으면 둘 다 보여 줌)
 *   · 헤어스타일 만드는 화면에서 위쪽 「Today's Stylepeek」 글자나 안드로이드 뒤로 버튼 → 홈으로
 *   · 쇼핑몰 안 「판매자 로그인」 링크(gyeol-partner-login) → 홈으로
 * (2026-12-02) 판매자 계정으로 쇼핑·예약 — 쇼핑몰 로그인 질문에 판매자 로그인으로 만든 손님 토큰으로 답함(SNS 로그인 없음)
 * (2026-12-26) 비밀번호 찾기 · 거절된 신청 정보 지우기 · 체험 중 맵·쇼핑몰에서 로그인하면 보던 화면으로 돌아가고 그쪽도 바로 로그인됨
 * (2026-12-01) 로그인하면 이 폰을 알림 받을 기기로 등록 → 입점 승인·거절, 새 예약, 예약 취소, 판매 알림
 *   서버: tryon-marketplace  POST /api/seller/login · POST/DELETE /api/seller/push
 *   토큰(30일)은 앱 저장소(Preferences)에 보관 — 15일 아래로 남으면 서버가 새 30일 토큰을 줌(자동 연장)
 * ========================================================================== */
(function () {
  'use strict';
  var C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  var P = C.Plugins || {};
  var MK = 'https://tryon-marketplace-web.choisunfriend.workers.dev';
  var MK_ORIGIN = new URL(MK).origin;
  var KEY = 'partner_token', KEY_EMAIL = 'partner_email', KEY_PUSH = 'partner_push_token', KEY_STATUS = 'partner_status', KEY_KINDS = 'partner_kinds';
  var PLATFORM = (C.getPlatform && C.getPlatform()) || 'android';
  // (2026-12-04) 언어 — 앱 화면(360shot)의 언어 설정(localStorage 'gyeol.lang')을 먼저 따르고, 없으면 기기 언어
  //   예전엔 기기 언어만 봐서, 기기가 한국어면 앱에서 English 로 바꿔도 판매자 화면·관리자 페이지가 한국어로 떴음
  function detectKo() {
    try { var v = localStorage.getItem('gyeol.lang'); if (v === 'ko' || v === 'en') return v === 'ko'; } catch (e) {}
    try { if (typeof uiLang !== 'undefined' && (uiLang === 'ko' || uiLang === 'en')) return uiLang === 'ko'; } catch (e) {}
    return (navigator.language || 'ko').toLowerCase().indexOf('ko') === 0;
  }
  var ko = detectKo();
  var T = function (k, e) { return ko ? k : e; };

  var state = { token: null, email: '', status: null, pushToken: null, kinds: null, pushOn: false, locked: false };
  // (2026-12-03) 10분 동안 안 쓰면 로그아웃(예전: 잠금만) — 판매자 앱 + 쇼핑몰·지도(iframe) 로그인까지 같이 풀림
  //   앱을 켜 둔 채 10분(30초마다 확인) · 백그라운드/앱 종료 뒤 10분 지나 다시 열 때 모두 해당
  //   이 폰 푸시 등록은 서버에서 지우지 않음 → 로그아웃돼 있어도 예약·판매 알림은 계속 옴(「로그아웃」 버튼은 알림까지 해제)
  //   「사용」 = 앱 화면 터치 + 쇼핑몰·지도 안에서 쓴 것(쇼핑몰이 30초마다 gyeol-activity 를 보냄) → 어디서 쓰든 앱·쇼핑몰 둘 다 로그인 유지
  var IDLE_MS = 10 * 60 * 1000, KEY_SEEN = 'partner_last_active', lastActive = Date.now();
  function markActive() { lastActive = Date.now(); if (state.token) pset(KEY_SEEN, String(lastActive)); }
  function idleTooLong(v) { var t = Number(v || 0); return !t || Date.now() - t > IDLE_MS; }

  function pget(k) { return P.Preferences ? P.Preferences.get({ key: k }).then(function (r) { return (r && r.value) || null; }) : Promise.resolve(null); }
  function pset(k, v) { return P.Preferences ? (v ? P.Preferences.set({ key: k, value: v }) : P.Preferences.remove({ key: k })) : Promise.resolve(); }

  function api(path, method, body, auth) {
    ko = detectKo();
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
    PN.addListener('registrationError', function (e) { console.warn('[partner] push', e); state.pushOn = false; drawHome(); });
    // 승인 알림이 오면 「심사 중」 → 승인 상태로
    var onReview = function (d) {
      if (d && d.kind === 'review' && d.decision === 'approve' && state.status === 'pending') { state.status = 'active'; pset(KEY_STATUS, 'active'); drawHome(); }
    };
    PN.addListener('pushNotificationReceived', function (n) { onReview(n && n.data); });
    // 알림을 눌러서 앱이 열리면 → 관리자 화면(예약이면 예약 화면, 판매면 주문 화면)
    PN.addListener('pushNotificationActionPerformed', function (a) {
      var d = (a && a.notification && a.notification.data) || {};
      onReview(d);
      openAdmin(d.kind === 'booking' || d.kind === 'booking-cancel' ? '/admin/bookings' : d.kind === 'sale' ? '/admin/orders' : '/admin');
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
      else { state.pushOn = false; drawHome(); toast(T('알림이 꺼져 있어요. 휴대폰 설정에서 Stylepeek Partner 알림을 켜 주세요.', 'Notifications are off. Turn them on in phone settings.')); }
    }).catch(function (e) { console.warn('[partner] push perm', e); });
  }
  function sendPushToken() {
    if (!state.token || !state.pushToken) return;
    api('/api/seller/push', 'POST', { token: state.pushToken, platform: PLATFORM }, true).then(function (r) {
      if (r.status === 401) { logout(true); return; }   // 토큰 만료 → 다시 로그인
      if (r.ok) { state.pushOn = true; drawHome(); }
      if (r.ok && r.data && r.data.token) { state.token = r.data.token; pset(KEY, state.token); }   // 자동 연장
    }).catch(function () {});
  }

  /* ---------- 로그인 ---------- */
  function login(email, password) {
    return api('/api/seller/login', 'POST', { email: email, password: password }, false).then(function (r) {
      if (!r.ok || !r.data.success || !r.data.token) {
        var err = new Error(r.data.error || T('로그인하지 못했어요', "Couldn't sign in"));
        if (r.status === 401) err.message = T('이메일 또는 비밀번호가 올바르지 않아요', 'Incorrect email or password');
        if (r.data.code === 'rejected') {
          err.rejected = true;
          err.message = T('입점 신청이 승인되지 않았어요', 'Your partner application was not approved') + (r.data.reason ? ' — ' + r.data.reason : '');
        }
        throw err;
      }
      state.token = r.data.token; state.email = email; state.status = r.data.status || 'active'; state.locked = false;
      state.kinds = r.data.kinds || null;
      return Promise.all([pset(KEY, state.token), pset(KEY_EMAIL, email), pset(KEY_STATUS, state.status), pset(KEY_KINDS, state.kinds ? JSON.stringify(state.kinds) : null)]);
    }).then(function () {
      var back = returnToShop;
      markActive(); startPush(); drawHome();
      loginShopFrames();
      if (back) { returnToShop = false; hideHome(); }   // 맵·쇼핑몰에서 로그인하러 온 것이면 보던 화면으로
    });
  }
  function logout(expired) {
    var t = state.pushToken;
    var done = function () {
      state.token = null; state.status = null; state.kinds = null; state.pushOn = false; state.locked = false;
      pset(KEY_SEEN, null); pset(KEY, null); pset('partner_customer_token', null); pset(KEY_STATUS, null); pset(KEY_KINDS, null);
      logoutShopFrames();
      showHome();
      if (expired) toast(T('로그인이 만료되었어요. 다시 로그인해 주세요.', 'Your sign-in expired. Please sign in again.'));
    };
    if (!expired && t && state.token) api('/api/seller/push', 'DELETE', { token: t }, true).then(done, done);
    else done();
  }
  // (2026-12-03) 10분 미사용 로그아웃 — 앱 토큰·쇼핑몰 손님 토큰 삭제 + 쇼핑몰·지도 iframe 로그아웃
  //   푸시 해제(DELETE)는 하지 않음 → 알림은 계속 받음. 이메일은 남겨 두어 다시 로그인할 때 비밀번호만 입력
  function idleLogout() {
    if (!state.token) return;
    state.token = null; state.status = null; state.kinds = null; state.pushOn = false; state.locked = false;
    pset(KEY_SEEN, null); pset(KEY, null); pset(KEY_CTOKEN, null); pset(KEY_STATUS, null); pset(KEY_KINDS, null);
    logoutShopFrames();
    showHome();
    toast(T('10분 동안 사용하지 않아 로그아웃되었어요. 다시 로그인해 주세요.', 'Signed out after 10 minutes of inactivity. Please sign in again.'));
  }
  function checkIdle() {
    if (!state.token) return Promise.resolve();
    return pget(KEY_SEEN).then(function (seen) {
      var t = Math.max(Number(seen || 0), lastActive);
      if (Date.now() - t > IDLE_MS) idleLogout();
    });
  }

  // (2026-12-02) 관리자 페이지 자동 로그인 — 앱 로그인으로 1회용 입장권을 받아 브라우저로 엶(/api/seller/handoff)
  //   입장권을 못 받으면(오프라인·만료 등) 예전처럼 관리자 주소를 그대로 엶(브라우저에서 로그인)
  function openUrl(url) {
    if (P.Browser) P.Browser.open({ url: url });
    else window.open(url, '_blank');
  }
  function openAdmin(path) {
    if (state.locked) { showHome(); toast(T('잠금을 먼저 풀어 주세요', 'Unlock first')); return; }   // 잠겨 있으면 자동 로그인 안 함(알림을 눌러도)
    ko = detectKo();
    var next = path || '/admin';
    // 언어를 항상 넘김(lang=ko / lang=en) — 안 넘기면 관리자 페이지가 브라우저(기기) 언어를 따라감
    if (!/[?&]lang=/.test(next)) next += (next.indexOf('?') >= 0 ? '&' : '?') + 'lang=' + (ko ? 'ko' : 'en');
    var plain = MK + next;
    if (!state.token || next.indexOf('/admin') !== 0) { openUrl(plain); return; }
    api('/api/seller/handoff', 'POST', { next: next }, true).then(function (r) {
      if (r.status === 401) { logout(true); return; }
      openUrl(r.ok && r.data && r.data.url ? r.data.url : plain);
    }, function () { openUrl(plain); });
  }

  /* ---------- 화면 ---------- */
  function css() {
    if (document.getElementById('partnerCss')) return;
    var s = document.createElement('style'); s.id = 'partnerCss';
    s.textContent =
      '#partnerHome{position:fixed;inset:0;z-index:9500;background:#FBF8F4;color:#1E1A16;overflow-y:auto;-webkit-overflow-scrolling:touch;' +
      'font-family:-apple-system,system-ui,"Noto Sans KR",sans-serif;padding:calc(env(safe-area-inset-top,0px) + 22px) 18px calc(env(safe-area-inset-bottom,0px) + 28px);box-sizing:border-box;}' +
      '#partnerHome[hidden]{display:none;}' +
      '#partnerHome .ph{max-width:480px;margin:0 auto;}' +
      '#partnerHome .brand{font:700 24px/1.2 Georgia,"Times New Roman",serif;margin:0;}' +
      '#partnerHome .sub{margin:4px 0 18px;font-size:13px;color:#7A6F66;}' +
      '#partnerHome .card{background:#fff;border:1px solid #E9DFD3;border-radius:16px;padding:16px;margin:0 0 12px;}' +
      '#partnerHome h3{margin:0 0 4px;font-size:16px;} #partnerHome p{margin:2px 0 10px;font-size:13px;color:#6E645B;line-height:1.5;}' +
      '#partnerHome .who{display:flex;align-items:center;justify-content:space-between;gap:8px;}' +
      '#partnerHome .who b{font-size:15px;word-break:break-all;}' +
      '#partnerHome .chip{display:inline-block;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:600;background:#EFE7DC;color:#6E645B;white-space:nowrap;}' +
      '#partnerHome .chip.ok{background:#E3F1E4;color:#2E6B34;} #partnerHome .chip.wait{background:#FFF1D6;color:#8A5A00;}' +
      '#partnerHome input{width:100%;box-sizing:border-box;height:46px;margin:0 0 8px;padding:0 12px;border:1px solid #E2D6C8;border-radius:10px;font-size:15px;background:#fff;}' +
      '#partnerHome button{width:100%;min-height:48px;margin:6px 0 0;border-radius:12px;border:1px solid #302D29;background:#fff;color:#302D29;font-size:15px;font-weight:600;text-align:left;padding:0 14px;display:flex;align-items:center;gap:10px;}' +
      '#partnerHome button .ic{font-size:20px;width:26px;text-align:center;} #partnerHome button .tx{flex:1;} #partnerHome button .ar{color:#B5A89A;}' +
      '#partnerHome button.pri{background:#302D29;color:#fff;justify-content:center;text-align:center;}' +
      '#partnerHome button.big{min-height:64px;background:#302D29;color:#fff;border-color:#302D29;font-size:16px;}' +
      '#partnerHome button.pri2{border-width:2px;font-size:16px;min-height:56px;}' +
      '#partnerHome button.big .ar{color:#C9BBAA;} #partnerHome button.ghost{border-color:#E2D6C8;color:#6E645B;font-weight:500;}' +
      '#partnerHome button:disabled{opacity:.45;} #partnerHome button[hidden]{display:none;}' +
      '#partnerHome .row2{display:flex;gap:8px;} #partnerHome .row2 button{flex:1;min-width:0;padding:0 10px;}' +
      '#partnerHome .row2 button .ar{display:none;}' +
      '#partnerHome .err{color:#B3261E;font-size:13px;min-height:18px;}' +
      '#partnerHome .sec{margin:18px 2px 6px;font-size:12px;font-weight:700;color:#9A8C7E;letter-spacing:.04em;}' +
      '#partnerHome .foot{margin-top:18px;font-size:12px;color:#9A8C7E;text-align:center;}' +
      '#partnerToast{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 80px);transform:translateX(-50%);z-index:9700;max-width:86%;padding:10px 14px;border-radius:10px;background:rgba(30,25,21,.92);color:#fff;font:13px/1.4 system-ui,sans-serif;display:none;}' +
      'header .brand-mark.partner-home-link{cursor:pointer;}' +
      'header .brand-mark.partner-home-link::before{content:"‹ ";opacity:.6;}';
    document.head.appendChild(s);
  }
  function toast(msg) {
    var t = document.getElementById('partnerToast');
    if (!t) { t = document.createElement('div'); t.id = 'partnerToast'; document.body.appendChild(t); }
    t.textContent = msg; t.style.display = 'block';
    clearTimeout(t._h); t._h = setTimeout(function () { t.style.display = 'none'; }, 4000);
  }
  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  var home;
  function ensureHome() {
    css();
    if (!home) {
      home = document.createElement('div'); home.id = 'partnerHome';
      document.body.appendChild(home);
    }
    return home;
  }
  function homeOpen() { return !!home && !home.hidden; }
  var returnToShop = false;   // (2026-12-26) 맵·쇼핑몰의 로그인 버튼으로 홈이 열렸으면 true
  function showHome(fromShop) { returnToShop = fromShop === true; ensureHome().hidden = false; drawHome(); }
  function hideHome() { if (home) home.hidden = true; }

  function btn(id, icon, text, cls, disabled) {
    return '<button type="button" id="' + id + '" class="' + (cls || '') + '"' + (disabled ? ' disabled' : '') + '>' +
      '<span class="ic">' + icon + '</span><span class="tx">' + text + '</span><span class="ar">›</span></button>';
  }

  function drawHome() {
    ko = detectKo();
    if (!home) return;
    var h = '<div class="ph"><h1 class="brand">Stylepeek Partner</h1>' +
      '<div class="sub">' + T('Today\'s Stylepeek 입점 판매자(미용실·옷가게)용 앱', 'For Today\'s Stylepeek partners — salons & shops') + '</div>';

    if (!state.token || state.locked) {
      h += '<div class="card"><h3>' + (state.locked ? T('다시 로그인해 주세요', 'Please sign in again') : T('판매자 로그인', 'Partner sign-in')) + '</h3>' +
        (state.locked ? '<p>' + T('10분 넘게 쓰지 않아 잠겼어요. 잠겨 있는 동안에도 푸시 알림은 계속 와요.', 'Locked after 10 minutes of inactivity. Push notifications keep coming while locked.') + '</p>' : '') +
        '<p' + (state.locked ? ' hidden' : '') + '>' + T('입점 신청 때 만든 이메일과 비밀번호로 로그인하세요. 로그인하면 예약·판매·승인 소식을 이 휴대폰의 푸시 알림으로 받아요.', 'Use the email and password from your partner application. You’ll then get push notifications on this phone for bookings, sales and approvals.') + '</p>' +
        '<input id="phEmail" type="email" autocomplete="username" placeholder="' + T('이메일', 'Email') + '" value="' + esc(state.email) + '">' +
        '<input id="phPw" type="password" autocomplete="current-password" placeholder="' + T('비밀번호', 'Password') + '">' +
        '<div class="err" id="phErr"></div>' +
        '<button class="pri" id="phLogin" type="button">' + T('로그인', 'Sign in') + '</button>' +
        // (2026-12-26) 거절된 신청이면 나타남 — 지우면 같은 이메일로 다시 신청할 수 있음
        '<button class="ghost" id="phErase" type="button" hidden style="justify-content:center;color:#B4442F">' + T('신청 정보 지우고 다시 신청하기', 'Erase my application and start over') + '</button>' +
        '<button class="ghost" id="phForgot" type="button" style="justify-content:center;border-color:transparent;background:transparent">' + T('비밀번호를 잊으셨나요?', 'Forgot your password?') + '</button>' +
        (state.locked ? '<button class="ghost" id="phOut2" type="button" style="justify-content:center">' + T('다른 계정으로 로그인(로그아웃)', 'Use another account (sign out)') + '</button>' : '') + '</div>' +
        (state.locked ? '' :
        '<div class="card"><h3>' + T('아직 입점 전이신가요?', 'Not a partner yet?') + '</h3>' +
        '<p>' + T('미용실은 대표 헤어스타일을 3D로 올리고 예약을 받을 수 있고, 옷가게는 상품을 올려 손님이 3D로 입어 보게 할 수 있어요.', 'Salons can publish signature hairstyles in 3D and take bookings. Shops can list items for customers to try on in 3D.') + '</p>' +
        // (2026-12-12) 「체험하기」 — 로그인 없이 촬영 → 스타일 → 3D 흐름을 먼저 둘러봄(올리기는 로그인 뒤)
        '<div class="row2">' + btn('phApply', '📝', T('입점 신청', 'Apply'), 'ghost') +
        btn('phTry', '👀', T('체험하기', 'Try it'), 'ghost') + '</div>' +
        '<p style="margin:8px 2px 0;font-size:12px">' + T('체험하기: 로그인 없이 촬영 → 스타일 → 3D 흐름을 볼 수 있어요. 「미용실에 올리기」는 입점·로그인 뒤에 돼요.', 'Try it: walk through shoot → style → 3D without signing in. “Upload to salon” needs a partner sign-in.') + '</p></div>');
    } else {
      var pending = state.status === 'pending';
      var k = state.kinds || {};
      var both = !k.salon && !k.shop;
      var chip = pending ? '<span class="chip wait">' + T('심사 중', 'Under review') + '</span>'
        : state.pushOn ? '<span class="chip ok">' + T('푸시 알림 켜짐', 'Push on') + '</span>'
        : '<span class="chip">' + T('푸시 알림 꺼짐', 'Push off') + '</span>';
      h += '<div class="card"><div class="who"><span><small style="display:block;font-size:12px;color:#9A8C7E">' + T('로그인 계정', 'Signed in as') + '</small><b>' + esc(state.email) + '</b></span>' + chip + '</div>' +
        '<p style="margin-top:8px">' + (pending
          ? T('입점 심사 중이에요. 승인되면 푸시 알림으로 알려 드리고, 그때부터 관리 기능을 쓸 수 있어요.', 'Your application is under review. We’ll send a push notification when it’s approved.')
          : T('새 예약·예약 취소·판매·승인 소식을 이 휴대폰의 푸시 알림으로 받아요.', 'You get push notifications on this phone for new bookings, cancellations, sales and approvals.')) + '</p></div>';

      // (2026-12-02) 단순하게 — 앱에서만 하는 일(헤어스타일 만들기) + 관리자 페이지 이동 하나로
      //   예약·미용실·주문·상품·정산은 모두 관리자 페이지 안 메뉴라 따로 버튼을 두지 않음
      if (k.salon || both) {
        h += '<div class="sec">' + T('미용실', 'SALON') + '</div>' +
          btn('phMake', '✂️', T('헤어스타일 등록하기', 'Add a hairstyle'), 'big') +
          '<p style="margin:6px 4px 4px">' + T('모델을 촬영해 3D로 만들고, 마지막 3D 화면에서 「미용실에 올리기」를 누르면 우리 미용실 헤어스타일로 등록돼요.', 'Photograph a model, build it in 3D, then tap “Upload to salon” on the 3D screen to add it to your salon.') + '</p>';
      }
      h += '<div class="sec">' + T('공통', 'GENERAL') + '</div>' +
        btn('phAdmin', '🗂️', T('관리자 페이지로 이동', 'Open the admin page'), 'pri2', pending) +
        '<p style="margin:6px 4px 4px">' + T((k.salon || both ? '예약·미용실·헤어스타일' : '') + (both ? '·' : '') + (k.shop || both ? '주문·상품·매장' : '') + '·정산을 관리해요. 앱에 로그인한 계정으로 바로 들어가요.',
          'Manage ' + (k.salon || both ? 'bookings, salon & hairstyles' : '') + (both ? ', ' : '') + (k.shop || both ? 'orders, products & shop' : '') + ' and payouts — signed in with this app account.') + '</p>' +
        // (2026-12-12) 관리자 모드 「내 계정」 — 비밀번호·개인정보 변경(/admin/account · 앱 로그인으로 자동 로그인)
        btn('phAccount', '🔑', T('비밀번호·개인정보 변경', 'Password & personal details'), 'ghost', pending) +
        btn('phPush', '🔔', T('푸시 알림 다시 연결', 'Reconnect push notifications'), 'ghost') +
        btn('phOut', '↩︎', T('로그아웃', 'Sign out'), 'ghost') +
        // (2026-12-08) 계정 탈퇴 — 앱스토어 5.1.1(v) · 심사 중이어도 됨 · 서버 DELETE /api/seller/account
        '<button class="ghost" id="phDelOpen" type="button" style="justify-content:center;color:#B4442F">' + T('계정 탈퇴', 'Delete account') + '</button>' +
        '<div class="card" id="phDelBox" hidden><h3>' + T('계정 탈퇴', 'Delete account') + '</h3>' +
        '<p>' + T('대표 계정이면 입점이 해지되고, 미용실·헤어스타일·매장·상품이 지도와 쇼핑몰에서 내려가요. 앞으로의 예약은 취소되고, 이 입점사의 모든 로그인 계정이 지워져요. 되돌릴 수 없어요. 판매·정산 기록은 법에 따라 정해진 기간 동안 보관돼요. 직원 계정이면 이 계정만 지워져요.',
          'If this is the owner account, your partnership ends: your salon, hairstyles, shop and products are removed from the map and shop, upcoming bookings are cancelled, and every sign-in for this partner is deleted. This can’t be undone. Sales and payout records are kept for the period required by law. A staff account deletes only that account.') + '</p>' +
        '<input id="phDelPw" type="password" autocomplete="current-password" placeholder="' + T('비밀번호 다시 입력', 'Re-enter your password') + '">' +
        '<div class="err" id="phDelErr"></div>' +
        '<button class="pri" id="phDelGo" type="button" style="background:#B4442F">' + T('탈퇴하기', 'Delete my account') + '</button>' +
        '<button class="ghost" id="phDelCancel" type="button" style="justify-content:center">' + T('취소', 'Cancel') + '</button></div>';
    }
    h += '<div class="foot">' + T('관리자 페이지는 브라우저로 열려요.', 'The admin page opens in your browser.') + '</div></div>';
    home.innerHTML = h;
    wireHome();
  }

  function on(id, fn) { var el = home.querySelector('#' + id); if (el) el.addEventListener('click', fn); }
  function wireHome() {
    if (!state.token || state.locked) {
      on('phOut2', function () { logout(false); });
      var rejected = null, eraseBtn = home.querySelector('#phErase');
      var go = function () {
        var em = home.querySelector('#phEmail').value.trim(), pw = home.querySelector('#phPw').value;
        var err = home.querySelector('#phErr'), b = home.querySelector('#phLogin');
        if (!em || !pw) { err.textContent = T('이메일과 비밀번호를 입력해 주세요', 'Enter your email and password'); return; }
        b.disabled = true; err.textContent = '';
        eraseBtn.hidden = true; rejected = null;
        login(em, pw).then(function () { toast(T('로그인했어요', 'Signed in')); }, function (e) {
          err.textContent = e.message; b.disabled = false;
          if (e.rejected) { rejected = { email: em, password: pw, confirm: 'DELETE' }; eraseBtn.hidden = false; }
        });
      };
      on('phForgot', function () { openAdmin('/seller/forgot'); });
      on('phErase', function () {
        if (!rejected || !window.confirm(T('신청 정보와 계정을 지울까요? 되돌릴 수 없어요.', 'Erase your application and account? This can’t be undone.'))) return;
        var err = home.querySelector('#phErr');
        eraseBtn.disabled = true; err.textContent = '';
        api('/api/seller/application', 'DELETE', rejected, false).then(function (r) {
          if (!r.ok || !r.data.success) { err.textContent = r.data.error || T('지우지 못했어요', "Couldn't erase it"); eraseBtn.disabled = false; return; }
          state.email = ''; pset(KEY_EMAIL, null);
          drawHome();
          toast(T('신청 정보를 지웠어요. 「입점 신청」에서 다시 신청할 수 있어요.', 'Your application was erased. Tap “Apply” to apply again.'));
        }, function () { err.textContent = T('인터넷 연결을 확인해 주세요', 'Check your internet connection'); eraseBtn.disabled = false; });
      });
      on('phLogin', go);
      var pwEl = home.querySelector('#phPw');
      if (pwEl) pwEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.target.blur(); go(); } });
      on('phApply', function () { openAdmin('/seller/apply'); });
      on('phTry', function () {
        hideHome();
        toast(T('체험 모드예요. 촬영 → 스타일 → 3D 순서로 둘러보세요. 위쪽 제목(또는 뒤로 버튼)을 누르면 로그인 화면으로 돌아가요.', 'Trial mode. Explore shoot → style → 3D. Tap the title at the top (or Back) to return to sign-in.'));
      });
      return;
    }
    on('phMake', function () {
      hideHome();
      toast(T('촬영 → 스타일 → 3D 순서로 만든 뒤 「미용실에 올리기」를 누르세요. 위쪽 제목을 누르면 홈으로 돌아가요.', 'Shoot → style → 3D, then tap “Upload to salon”. Tap the title at the top to return home.'));
    });
    on('phAdmin', function () { openAdmin('/admin'); });
    on('phAccount', function () { openAdmin('/admin/account'); });
    on('phPush', function () { startPush(); toast(T('알림을 다시 연결했어요', 'Alerts reconnected')); });
    on('phOut', function () { logout(false); });
    var delBox = home.querySelector('#phDelBox');
    on('phDelOpen', function () { delBox.hidden = false; delBox.scrollIntoView({ block: 'center', behavior: 'smooth' }); });
    on('phDelCancel', function () { delBox.hidden = true; });
    on('phDelGo', function () {
      var pw = home.querySelector('#phDelPw').value, err = home.querySelector('#phDelErr'), b = home.querySelector('#phDelGo');
      if (!pw) { err.textContent = T('비밀번호를 입력해 주세요', 'Enter your password'); return; }
      if (!window.confirm(T('정말 탈퇴할까요? 되돌릴 수 없어요.', 'Delete your account? This can’t be undone.'))) return;
      b.disabled = true; err.textContent = '';
      api('/api/seller/account', 'DELETE', { password: pw, confirm: 'DELETE' }, true).then(function (r) {
        if (!r.ok || !r.data.success) { err.textContent = (r.data && r.data.error) || T('탈퇴하지 못했어요', "Couldn't delete the account"); b.disabled = false; return; }
        state.email = ''; pset(KEY_EMAIL, null);
        logout(true);   // 서버에서 기기·계정이 이미 지워져서 푸시 해제 요청은 보내지 않음
        toast(T('탈퇴했어요. 그동안 이용해 주셔서 감사합니다.', 'Your account has been deleted. Thank you for being with us.'));
      }, function () { err.textContent = T('인터넷 연결을 확인해 주세요', 'Check your internet connection'); b.disabled = false; });
    });
  }

  // 헤어스타일 만드는 화면 → 홈: 위쪽 「Today's Stylepeek」 글자
  function wireBrand() {
    var b = document.querySelector('header .brand-mark');
    if (!b || b.dataset.partnerHome) return;
    b.dataset.partnerHome = '1';
    b.classList.add('partner-home-link');
    b.setAttribute('role', 'button');
    b.addEventListener('click', showHome);
  }
  // 쓰는 중이면 「마지막 사용」 갱신(저장은 최대 1분에 한 번) · 30초마다 10분 지났는지 확인 · 백그라운드에서 돌아왔을 때도 확인
  function wireIdle() {
    var touch = function () {
      var n = Date.now(); lastActive = n;
      if (n - (wireIdle._t || 0) > 60000) { wireIdle._t = n; markActive(); }
    };
    ['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach(function (ev) { document.addEventListener(ev, touch, { capture: true, passive: true }); });
    // 쇼핑몰·지도(iframe)를 누르면 앱 창이 blur 됨 → 사용으로 셈
    window.addEventListener('blur', function () { if (document.activeElement && document.activeElement.tagName === 'IFRAME') touch(); });
    wireIdle.touch = touch;
    setInterval(checkIdle, 30000);
    if (!P.App) return;
    P.App.addListener('appStateChange', function (st) {
      if (!state.token) return;
      if (!st.isActive) { markActive(); return; }
      checkIdle().then(function () { if (state.token) markActive(); });
    });
  }
  // 안드로이드 뒤로 버튼 — 홈이 아니면 홈으로, 홈이면 앱 닫기
  function wireBack() {
    if (!P.App || PLATFORM !== 'android') return;
    P.App.addListener('backButton', function () {
      if (!homeOpen()) showHome();
      else if (P.App.exitApp) P.App.exitApp();
    });
  }

  /* ---------- 쇼핑몰(iframe) 연결 ---------- */
  // 쇼핑몰 iframe 에 「판매자 앱 안」이라고 알려 줌 → 쇼핑몰의 「판매자 로그인」이 이 앱 홈을 엶
  function announce(f) {
    try { if (f.contentWindow && String(f.src).indexOf(MK_ORIGIN) === 0) f.contentWindow.postMessage({ type: 'gyeol-partner-app' }, MK_ORIGIN); } catch (e) {}
  }
  // (2026-12-03) 쇼핑몰·지도 iframe 로그아웃 — { type:'gyeol-auth', token:null } → 쇼핑몰이 바로 로그아웃 상태로
  function logoutShopFrames() {
    shopLoggedOut = false;
    var fs = document.getElementsByTagName('iframe');
    for (var i = 0; i < fs.length; i++) {
      var f = fs[i];
      if (String(f.src).indexOf(MK_ORIGIN) !== 0) continue;
      try { f.contentWindow.postMessage({ type: 'gyeol-auth', token: null }, MK_ORIGIN); } catch (e) {}
    }
  }
  // (2026-12-26) 판매자 로그인 직후 — 이미 열려 있는 쇼핑몰·지도에도 손님 토큰을 보내 바로 로그인 상태로
  function loginShopFrames() {
    shopLoggedOut = false;
    var fs = [].slice.call(document.getElementsByTagName('iframe')).filter(function (f) { return String(f.src).indexOf(MK_ORIGIN) === 0; });
    if (!fs.length) return;
    customerToken().then(function (t) {
      if (t) fs.forEach(function (f) { if (f.contentWindow) replyShop(f.contentWindow, { type: 'gyeol-auth', token: t }); });
    });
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
  // (2026-12-02) 판매자 계정으로 쇼핑·예약 — 쇼핑몰이 「로그인돼 있나?」(gyeol-auth-get)·로그인 버튼(gyeol-login)을 보내면
  //   판매자 로그인으로 받은 손님 토큰(/api/seller/customer-session · 판매자 한 명당 손님 계정 하나)으로 답함 → SNS 로그인 없음
  //   잠겨 있거나 판매자 로그인 전이면 토큰을 주지 않음(로그인 버튼이면 판매자 홈을 띄움)
  var KEY_CTOKEN = 'partner_customer_token', CTOKEN_RE = /^gy_[0-9a-f]{64}$/, shopLoggedOut = false;
  function customerToken() {
    if (!state.token || state.locked || shopLoggedOut) return Promise.resolve(null);
    return pget(KEY_CTOKEN).then(function (t) {
      if (t && CTOKEN_RE.test(t)) return t;
      return api('/api/seller/customer-session', 'POST', { platform: PLATFORM }, true).then(function (r) {
        if (r.status === 401) { logout(true); return null; }
        var tk = r.ok && r.data && CTOKEN_RE.test(r.data.token || '') ? r.data.token : null;
        if (tk) pset(KEY_CTOKEN, tk);
        return tk;
      }, function () { return null; });
    });
  }
  function replyShop(src, msg) { try { src.postMessage(msg, MK_ORIGIN); } catch (e) {} }
  window.addEventListener('message', function (e) {
    if (e.origin !== MK_ORIGIN) return;
    var d = e.data;
    if (!d || typeof d !== 'object') return;
    if (wireIdle.touch) wireIdle.touch();   // 쇼핑몰에서 온 메시지 = 사용 중
    if (d.type === 'gyeol-activity') return;
    if (d.type === 'gyeol-partner-login') { showHome(true); return; }
    if (d.type === 'gyeol-auth-get') {
      customerToken().then(function (t) { replyShop(e.source, { type: 'gyeol-auth', token: t }); });
      return;
    }
    if (d.type === 'gyeol-login') {
      shopLoggedOut = false;
      if (!state.token || state.locked) {
        replyShop(e.source, { type: 'gyeol-login-error', error: T('판매자 로그인 후 이용해 주세요', 'Please sign in as a partner first') });
        showHome(true);
        return;
      }
      customerToken().then(function (t) {
        if (t) { replyShop(e.source, { type: 'gyeol-auth', token: t }); toast(T('판매자 계정으로 로그인했어요', 'Signed in with your partner account')); }
        else replyShop(e.source, { type: 'gyeol-login-error', error: T('로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요', "Couldn't sign in. Please try again.") });
      });
      return;
    }
    if (d.type === 'gyeol-logout') {   // 쇼핑몰에서 로그아웃·탈퇴 → 이 앱의 손님 토큰을 버림(다음 로그인 버튼 때 다시 받음)
      shopLoggedOut = true;
      pset(KEY_CTOKEN, null);
    }
  });

  /* ---------- 시작 ---------- */
  // (2026-12-15) AI 에이전트 링크(?from=agent)로 열린 경우 — 입점주도 손님처럼 입혀 보기·결과(AR 글래스 영상) 보내기를 써야 하므로 판매자 홈으로 덮지 않음
  var AGENT_MODE = /[?&]from=agent(&|$)/.test(location.search);
  function boot() {
    ensureHome();   // 손님 화면보다 먼저 덮음
    if (AGENT_MODE) hideHome();
    Promise.all([pget(KEY), pget(KEY_EMAIL), pget(KEY_PUSH), pget(KEY_STATUS), pget(KEY_KINDS)]).then(function (v) {
      state.token = v[0]; state.email = v[1] || ''; state.pushToken = v[2]; state.status = v[3];
      try { state.kinds = v[4] ? JSON.parse(v[4]) : null; } catch (e) { state.kinds = null; }
      return pget(KEY_SEEN).then(function (seen) {
        if (state.token && idleTooLong(seen)) {   // 앱을 닫아 둔 지 10분 넘음 → 로그아웃(푸시 등록은 유지)
          state.token = null; state.status = null; state.kinds = null;
          pset(KEY, null); pset(KEY_CTOKEN, null); pset(KEY_STATUS, null); pset(KEY_KINDS, null); pset(KEY_SEEN, null);
          setTimeout(function () { toast(T('10분 동안 사용하지 않아 로그아웃되었어요. 다시 로그인해 주세요.', 'Signed out after 10 minutes of inactivity. Please sign in again.')); }, 300);
        }
      });
    }).then(function () {
      if (!AGENT_MODE) showHome();
      wireBrand(); setTimeout(wireBrand, 1500);
      wireBack();
      wireIdle();
      markActive();
      watchFrames();
      if (state.token) startPush();   // 등록 → registration → 서버에 다시 알림(만료면 401 → 로그아웃)
    });
  }
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
})();
