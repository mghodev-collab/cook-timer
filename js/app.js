(function () {
  "use strict";

  var FOODS = window.FOODS || [];
  var STORAGE_KEY = "kitchen-timer:v1";
  var CUSTOM_ID = "custom";

  // 초점 테두리는 키보드로 쓸 때만 보여 줌 (손가락·마우스로 누르면 html.tap이 붙어 숨김)
  var html = document.documentElement;
  html.classList.add("tap");
  document.addEventListener("pointerdown", function () { html.classList.add("tap"); }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Tab" || (/^(Arrow|Enter$|Escape$| $)/.test(e.key) && e.target.tagName !== "INPUT")) html.classList.remove("tap");
  }, true);

  // ───────── helpers ─────────
  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function clock(sec) {
    sec = Math.max(0, Math.ceil(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ":" + pad(m) : pad(m)) + ":" + pad(s);
  }
  function human(sec) {
    var m = Math.floor(sec / 60), s = sec % 60, out = [];
    if (m) out.push(m + "분");
    if (s) out.push(s + "초");
    return out.join(" ") || "0초";
  }
  function findFood(id) {
    for (var i = 0; i < FOODS.length; i++) if (FOODS[i].id === id) return FOODS[i];
    return null;
  }

  // ───────── audio (unlocked on first tap for iOS) ─────────
  var audioCtx = null;
  function unlockAudio() {
    if (audioCtx) { if (audioCtx.state === "suspended") audioCtx.resume(); return; }
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) { try { audioCtx = new Ctx(); } catch (e) {} }
  }
  // 소리가 막혀 있으면 풀어 달라고 요청하고, 바로 풀렸을 때만 울림 (밀린 소리가 한꺼번에 나지 않게)
  var resuming = false;
  function awake() { // 지금 소리를 낼 수 있으면 true. 막혀 있으면 풀어 달라고 요청만 하고, 울리는 중이면 다음 tick이 다시 시도
    if (!audioCtx || resuming) return false;
    if (audioCtx.state === "running") return true;
    resuming = true;
    audioCtx.resume().then(function () { resuming = false; }, function () { resuming = false; });
    return false;
  }
  // 알람 소리 (sounds/ 안의 파일, 설정 페이지에서 고름). 고른 것 하나만 불러오고, 못 불러오면 아래 sound()로 울림
  var SOUND_KEY = "kitchen-timer:sound:v1";
  var SOUNDS = [["beeps", "전자음"], ["timer", "타이머"], ["nudge", "톡톡"], ["drip", "물방울"], ["awaken", "기상"]]; // 설정에 보이는 순서
  var SOUND_DEFAULT = "beeps"; // 아직 안 골랐을 때
  var SOUND_DIR = new URL("../sounds/", document.currentScript.src).href;
  var buffers = {}, loading = {}, ringer = null;
  function soundId() {
    var id = null;
    try { id = localStorage.getItem(SOUND_KEY); } catch (e) {}
    return SOUNDS.some(function (s) { return s[0] === id; }) ? id : SOUND_DEFAULT;
  }
  function loadSound(id) {
    var Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (buffers[id]) return Promise.resolve(buffers[id]);
    if (!loading[id]) {
      loading[id] = (Off && window.fetch ? fetch(SOUND_DIR + id + ".mp3") : Promise.reject()).then(function (r) {
        if (!r.ok) throw 0;
        return r.arrayBuffer();
      }).then(function (data) {
        return new Promise(function (ok, no) { new Off(1, 44100, 44100).decodeAudioData(data, ok, no); });
      }).then(function (b) { return (buffers[id] = b); });
      loading[id].catch(function () { loading[id] = null; }); // 다음에 다시 시도
    }
    return loading[id];
  }
  // 소리를 냄. 정한 시간이 지나면 화면이 멈춰 있어도 스스로 끝남
  function playSound(buf, sec) {
    var s = audioCtx.createBufferSource(), g = audioCtx.createGain(), t = audioCtx.currentTime;
    s.buffer = buf; s.loop = sec > buf.duration;
    s.connect(g); g.connect(audioCtx.destination);
    g.gain.setValueAtTime(1, t + sec - 0.3); g.gain.linearRampToValueAtTime(0, t + sec);
    s.start(t); s.stop(t + sec);
    var me = { stop: function () { // 뚝 끊기지 않게 아주 짧게 줄임
      var n = audioCtx.currentTime;
      g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(1, n); g.gain.linearRampToValueAtTime(0, n + 0.04);
      try { s.stop(n + 0.05); } catch (e) {}
    } };
    s.onended = function () { me.ended = true; };
    return me;
  }
  function hush() { if (ringer) { ringer.stop(); ringer = null; } }
  // 끝난 타이머가 울리는 동안 tick이 1.5초마다 부름. 파일 소리는 이어서 반복되므로 처음 한 번만 켬
  function ring() {
    if (!awake() || (ringer && ringer.alarm && !ringer.ended)) return;
    var id = soundId();
    if (!buffers[id]) { loadSound(id).catch(function () {}); sound(); return; }
    hush();
    ringer = playSound(buffers[id], 62); // 1분 뒤 자동 멈춤과 맞춤
    ringer.alarm = true;
  }
  // 뜸 시작 알림: 한 번만 짧게
  function beep() {
    if (!awake()) return;
    var id = soundId();
    if (!buffers[id]) { loadSound(id).catch(function () {}); sound(); return; }
    hush();
    ringer = playSound(buffers[id], Math.min(4, buffers[id].duration));
  }
  // 소리 파일을 못 불러왔을 때(인터넷이 끊겼을 때) 쓰는 기본 삑 소리
  function sound() {
    var t0 = audioCtx.currentTime;
    [0, 0.25, 0.5].forEach(function (d) {
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(880, t0 + d);
      g.gain.setValueAtTime(0.3, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + d + 0.2);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t0 + d); o.stop(t0 + d + 0.22);
    });
  }
  document.addEventListener("pointerdown", unlockAudio, { passive: true });
  document.addEventListener("pointerup", unlockAudio, { passive: true }); // 터치는 손을 뗄 때 허용됨

  // ───────── state ─────────
  // timer: { id, food, title, total, endAt|null, remaining (when paused), done, ack }
  var timers = [];
  var lastRaw = null;  // 이 탭이 마지막으로 읽거나 쓴 저장 내용
  var restHeard = {};  // 이 탭에서 뜸 알림이 이미 지나간 타이머
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(timers)); } catch (e) {}
    try { lastRaw = localStorage.getItem(STORAGE_KEY); } catch (e) {}
  }
  // 다른 탭에서 바뀐 타이머를 가져옴. 바꾸기 전에 항상 먼저 불러야 다른 탭의 타이머를 덮어쓰지 않음
  function sync() {
    var raw, saved, mine = {};
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      if (raw === lastRaw) return;
      saved = JSON.parse(raw);
      if (!Array.isArray(saved)) saved = []; // 저장 내용이 깨져도 화면은 나오게
    } catch (e) { return; }
    lastRaw = raw;
    timers.forEach(function (t) { mine[t.id] = t; });
    timers = saved.map(function (t) {
      if (mine[t.id]) return Object.assign(mine[t.id], t); // 버튼에 연결된 타이머를 그대로 유지
      if (t.restDone) restHeard[t.id] = true;
      return t;
    });
  }
  // ───────── 내 시간: 알람을 끈 뒤 물어본 답으로 다음 시간을 맞춤 (이 브라우저에만 저장) ─────────
  // { ask: [물어볼 것], times: { "음식|종류|켜진 보정": { sec, dir, less, good, more, skip, off } } }
  var MINE_KEY = "kitchen-timer:mine:v1";
  var mine = { ask: [], times: {} }, mineRaw = null;
  var redrawPicker = null; // 내 시간이 바뀌면 타이머 판을 다시 그림
  // 다른 탭에서 바뀐 내용이 있으면 가져옴. 바뀌었으면 true
  function readMine() {
    try {
      var raw = localStorage.getItem(MINE_KEY);
      if (raw === mineRaw) return false;
      mineRaw = raw;
      var m = JSON.parse(raw) || {};
      mine = { ask: Array.isArray(m.ask) ? m.ask : [], times: m.times || {} };
    } catch (e) { mine = { ask: [], times: {} }; }
    return true;
  }
  function saveMine() {
    try { localStorage.setItem(MINE_KEY, JSON.stringify(mine)); mineRaw = localStorage.getItem(MINE_KEY); } catch (e) {}
  }
  function record(key) { return mine.times[key] || (mine.times[key] = { less: 0, good: 0, more: 0, skip: 0 }); }
  // 알람을 끄거나 소리가 저절로 멈춘 타이머를 물어볼 목록에 넣음
  function askLater(t) {
    var now = Date.now();
    if (!t.my || !t.done || t.asked) return;
    t.asked = true;
    var late = now - (t.endedAt || t.doneAt || now) > 50000; // 늦게 끈 것은 더 익었을 수 있어서 안내를 붙임
    readMine();
    var rec = mine.times[t.my.key];
    if (rec && (rec.skip >= 2 || (rec.good >= 2 && rec.sec === t.my.cook))) return; // 두 번 닫았거나, 같은 시간에 연달아 두 번 딱 좋다고 함 (한 번은 잘못 눌렀을 수 있음)
    mine.ask = mine.ask.filter(function (a) { return a.key !== t.my.key; }).concat([Object.assign({ at: now, id: t.id, late: late }, t.my)]).slice(-3); // 오래된 것은 묻지 않음
    saveMine();
  }
  function pendingAsks() { return mine.ask.filter(function (a) { return Date.now() - a.at < 3 * 3600000; }).reverse(); }
  // 한 번이라도 답했으면 저장 안내를 더 보여 주지 않음
  function answered() { return Object.keys(mine.times).some(function (k) { var r = mine.times[k]; return r.less + r.good + r.more; }); }
  function dropAsk(a) { mine.ask = mine.ask.filter(function (x) { return x.key !== a.key; }); }
  // 답 저장: dir는 -1(덜 익음), 0(딱 좋음), 1(너무 익음). 보여 줄 문구와 되돌릴 때 쓸 이전 기록을 돌려줌
  function answer(a, dir) {
    readMine();
    var prev = mine.times[a.key] ? Object.assign({}, mine.times[a.key]) : null;
    var rec = record(a.key), step = a.base < 120 ? 10 : a.base < 600 ? 30 : a.base < 1200 ? 60 : 120;
    if (dir && rec.dir === -dir) step /= 2; // 지난번과 반대로 답하면 그 사이로 좁힘
    var low = a.noLess ? a.base : Math.ceil(a.base * .7 / 5) * 5;
    // −30초를 거듭 눌러 빨리 끝낸 것은 실제 조리로 보기 어려워서, 처음 맞춘 시간에서 조절 (한 번이나 10%까지는 실제로 봄)
    var plan = a.plan || a.base, cooked = a.cook < plan - Math.max(30, plan * .1) || a.cook > a.base * 2 ? plan : a.cook;
    var want = cooked - dir * step;
    var was = rec.sec;
    rec.sec = Math.min(a.base * 2, Math.max(low, want));
    if (dir || rec.sec !== was) rec.good = 0; // 같은 시간에 연달아 답한 것만 셈
    if (dir) rec.dir = dir; // "딱 좋아요" 뒤에도 남겨서, 반대로 답하면 전에 아니라던 시간으로 돌아가지 않게 절반만 바꿈
    rec.skip = 0; rec.off = false;
    rec[dir < 0 ? "less" : dir ? "more" : "good"]++;
    dropAsk(a); saveMine();
    var to = (a.rest ? "조리 " : "") + human(rec.sec) + (rec.sec % 60 ? "로" : "으로");
    return { prev: prev, text: a.noLess && want < low ? "속까지 익어야 해서 기본 시간보다 줄이지 않아요"
      : (rec.sec !== want ? "더 바꾸지 않고 " : dir ? "다음엔 " : "다음에도 ") + to + " 맞춰 둘게요" };
  }
  function unanswer(a, prev) {
    readMine();
    if (prev) mine.times[a.key] = prev; else delete mine.times[a.key];
    dropAsk(a); mine.ask.push(a); saveMine();
  }
  function skipAsk(a) {
    readMine();
    record(a.key).skip++;
    dropAsk(a); saveMine();
  }

  function remainingOf(t) { return t.endAt ? (t.endAt - Date.now()) / 1000 : t.remaining; }

  // ───────── timers ─────────
  var dock = null;  // 화면 아래 막대

  var added = null; // 이 탭에서 방금 켠 타이머 { id, until }: 막대에 이름이 안 보일 때 잠깐 알려 줌
  function addTimer(food, title, sec, rest, my) {
    unlockAudio();
    loadSound(soundId()).catch(function () {}); // 끝날 때 바로 울리게 미리 불러옴
    askNotify();
    sync();
    timers.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      food: food, title: title, total: sec,
      endAt: Date.now() + sec * 1000, remaining: sec, done: false, ack: false, rest: rest || 0, restDone: false, my: my || null
    });
    added = { id: timers[0].id, until: Date.now() + 3000 };
    save();
    tick();
  }

  // ───────── 앱으로 설치: 설치할 수 있는 브라우저에서만 버튼을 보여 줌 ─────────
  // { n: 끝난 타이머 횟수(3까지), x: 한 줄 안내를 닫았거나 설치 창에서 취소함, i: 설치할 수 있는 브라우저 }
  var APP_KEY = "kitchen-timer:app:v1";
  var refreshInstall = null; // tick이 부름
  function readApp() { try { return JSON.parse(localStorage.getItem(APP_KEY)) || {}; } catch (e) { return {}; } }
  function saveApp(a) { try { localStorage.setItem(APP_KEY, JSON.stringify(a)); } catch (e) {} }
  function finished() {
    var a = readApp();
    if ((a.n || 0) < 3) { a.n = (a.n || 0) + 1; saveApp(a); }
  }
  function buildInstall() {
    var wide = $("#appInstall"), main = $("main.home"), ask = null, row = null, sheet = null;
    var ua = navigator.userAgent;
    // 아이폰·아이패드(맥으로 표시됨)는 설치 창을 띄울 수 없어 순서를 안내. 카카오톡 같은 앱 안의 화면은 제외
    var ios = (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) &&
      /Version\/|CriOS\//.test(ua) && /Safari\//.test(ua) && !/KAKAOTALK|NAVER|DaumApps|Instagram|FBAN|FBAV|Line\//i.test(ua);
    var app = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
    window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); ask = e; var a = readApp(); if (!a.i) { a.i = true; saveApp(a); } refresh(); });
    window.addEventListener("appinstalled", function () { ask = null; app = true; var a = readApp(); delete a.i; saveApp(a); refresh(); });
    if (!wide) return;

    function button(cls, text, fn) { var b = el("button", cls, text); b.type = "button"; b.addEventListener("click", fn); return b; }
    function dismiss() { var a = readApp(); a.x = true; saveApp(a); refresh(); }
    function install() {
      if (!ask) { openSheet(); return; } // 아이폰이거나, 취소한 뒤라 설치 창을 다시 띄울 수 없을 때는 순서를 안내
      var e = ask;
      ask = null; // 한 번만 쓸 수 있음. 취소해도 맨 아래 버튼은 남음
      e.prompt();
      e.userChoice.then(function (c) { if (c.outcome !== "accepted") dismiss(); else refresh(); });
    }
    function openSheet() {
      if (!sheet) {
        sheet = el("dialog", "app-sheet");
        sheet.setAttribute("aria-labelledby", "appSheetTitle");
        var chrome = /CriOS\//.test(ua), where = chrome ? "크롬에서 " : /EdgiOS|Whale|OPT\/|DuckDuckGo/.test(ua) ? "" : "사파리에서 "; // 다른 브라우저는 이름을 붙이지 않음
        var h = el("h2", null, ios ? where + "홈 화면에 추가하기" : "메뉴에서 설치하기"), ol = el("ol");
        h.id = "appSheetTitle";
        // 아이폰 사파리는 기본 설정에서 공유 버튼이 주소창 옆 ··· 안에 있음(iOS 26부터). 크롬은 주소창에 바로 있음
        (ios ? (chrome ? [] : [["M5 12h.01M12 12h.01M19 12h.01", "주소창 옆 ··· 누르기", "공유 버튼이 바로 보이면 건너뛰세요"]]).concat([
         ["M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2", "공유 버튼 누르기", chrome ? "주소창에 있는 이 그림이에요" : "네모에서 화살표가 올라가는 그림이에요"],
         ["M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4zM12 8v8M8 12h8", "목록을 내려 \"홈 화면에 추가\" 누르기", "없으면 맨 아래 \"동작 편집\"에서 넣을 수 있어요"],
         ["M5 12.5l4.5 4.5L19 7.5", "\"추가\" 누르기", "\"웹 앱으로 열기\"가 보이면 켜 두세요"]])
          : [["M12 5h.01M12 12h.01M12 19h.01", "브라우저 메뉴 열기", "크롬은 오른쪽 위 점 세 개예요"],
         ["M12 4v11M8 11l4 4 4-4M5 20h14", "\"설치\"가 들어간 메뉴 누르기", "\"홈 화면에 추가\"로 보일 수도 있어요"]]).forEach(function (s) {
          var li = el("li"), i = el("i"), p = el("span", null, s[1]);
          i.setAttribute("aria-hidden", "true");
          i.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + s[0] + '"/></svg>';
          p.appendChild(el("small", null, s[2]));
          li.appendChild(i); li.appendChild(p); ol.appendChild(li);
        });
        sheet.appendChild(h); sheet.appendChild(ol);
        sheet.appendChild(el("p", null, "앱에서는 내 시간 기록이 새로 시작돼요.")); // 아이폰은 홈 화면 앱의 저장 공간이 사파리와 따로임
        sheet.appendChild(button("app-btn app-wide", "확인", function () { sheet.close(); }));
        sheet.addEventListener("click", function (e) { if (e.target === sheet) sheet.close(); }); // 바깥을 누르면 닫음
        document.body.appendChild(sheet);
      }
      $("p", sheet).hidden = !ios || !Object.keys(mine.times).length;
      if (!sheet.open) sheet.showModal();
    }
    function refresh() {
      var a = readApp(), can = !app && (ios || !!ask);
      wide.hidden = app || !(can || a.i); // 취소한 뒤에도 마음이 바뀌면 설치할 수 있게 남겨 둠
      // 타이머가 돌거나 "어땠어요?"를 묻는 동안에는 끼어들지 않음. 한 번 나온 줄은 그대로 둠
      var show = can && main && !a.x && (!!row || ((a.n || 0) >= 3 && !timers.length && !pendingAsks().length));
      if (show && !row) {
        row = el("aside", "app-row");
        row.setAttribute("aria-label", "앱 설치 안내");
        var ic = el("span", "app-ic"), img = el("img"), p = el("p", null, "앱으로 바로 열기");
        img.src = (window.SITE_ROOT || "./") + "logo.png"; img.alt = ""; ic.appendChild(img);
        p.appendChild(el("small", null, "주소창 없이 넓게 써요"));
        var x = button("app-x", null, dismiss);
        x.setAttribute("aria-label", "설치 안내 닫기");
        row.appendChild(ic); row.appendChild(p); row.appendChild(button("app-btn", ios ? "추가" : "설치", install)); row.appendChild(x);
        main.parentNode.insertBefore(row, main.nextSibling);
      } else if (!show && row) { row.remove(); row = null; }
      if (sheet && sheet.open && timers.some(function (t) { return t.done && !t.ack; })) sheet.close(); // 알람이 울리면 끄는 버튼을 가리지 않게
    }
    if (ios) wide.firstChild.data = "홈 화면에 추가 ";
    wide.addEventListener("click", install);
    refreshInstall = refresh;
    refresh();
  }

  function removeTimer(id) {
    sync();
    timers.forEach(function (t) { if (t.id === id) askLater(t); });
    timers = timers.filter(function (t) { return t.id !== id; });
    save(); tick();
  }

  function togglePause(t) {
    sync();
    if (t.done) return;
    if (t.endAt) { t.remaining = remainingOf(t); t.endAt = null; }
    else { t.endAt = Date.now() + t.remaining * 1000; }
    save(); tick();
  }

  function addTime(t, s) {
    sync();
    if (t.my && !t.restDone) t.my.cook += s; // 뜸 들이는 중에 늘린 것은 조리 시간이 아님
    if (t.asked) { // 더 익히면 끝난 뒤 다시 물어봄
      t.asked = false;
      readMine(); mine.ask = mine.ask.filter(function (a) { return a.id !== t.id; }); saveMine();
    }
    if (t.done) { t.done = false; t.ack = false; t.endAt = Date.now() + s * 1000; t.total = s; t.rest = 0; }
    else if (t.endAt) t.endAt += s * 1000;
    else t.remaining += s;
    t.total = Math.max(t.total, remainingOf(t));
    save(); tick();
  }

  var lastBeep = 0;
  var hushTry = null; // 설정 페이지에서 들어 보던 소리를 멈춤
  function tick() {
    sync();
    if (readMine() && redrawPicker) redrawPicker();
    var now = Date.now(), ringing = false, running = 0, soonest = null, changed = false, restRing = false;
    timers.forEach(function (t) {
      var rem = remainingOf(t);
      if (!t.done && t.rest > 0 && !restHeard[t.id] && t.endAt && rem <= t.rest) {
        var first = !t.restDone; // 소리는 탭마다, 저장과 알림창은 먼저 안 탭에서만
        restHeard[t.id] = true;
        if (first) { t.restDone = true; changed = true; }
        if (rem > 0 && t.rest - rem <= 30) { restRing = true; if (first) notifyRest(t); }
      }
      if (!t.done && rem <= 0) {
        t.done = true; t.endedAt = t.endAt; t.endAt = null; t.remaining = 0; t.doneAt = now; changed = true; finished();
        notify(t);
      }
      if (t.done && !t.ack && now - (t.doneAt || now) > 60000) { t.ack = true; askLater(t); changed = true; } // 1분 후 자동 멈춤
      if (t.done && !t.ack) ringing = true;
      if (!t.done && t.endAt) { running++; if (soonest === null || rem < soonest.rem) soonest = { rem: rem, t: t }; }
    });
    if (changed) save();
    if (refreshInstall) refreshInstall();
    if (restRing) {
      if (!ringing) beep();
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    }
    if (ringing && now - lastBeep > 1500) {
      if (hushTry) hushTry();
      lastBeep = now; ring();
      if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
    }
    if (!ringing && ringer && ringer.alarm) hush(); // 알람을 끄면 바로 조용하게
        document.title = ringing ? "⏰ 완료! · 요리 타이머"
      : soonest ? clock(soonest.rem) + " · " + soonest.t.title.replace(/^\S+\s/, "")
      : BASE_TITLE;
    setWakeLock(running > 0 || ringing);
    if (dock) dock.update();
    guardBack();
  }

  function notifyRest(t) {
    if (!("Notification" in window) || Notification.permission !== "granted" || !document.hidden) return;
    try { new Notification("♨️ 불 끄고 뚜껑 덮으세요", { body: t.title + " · 이제 뜸 들이기", tag: t.id + "-rest" }); } catch (e) {}
  }
  // ───────── notifications ─────────
  function askNotify() {
    if ("Notification" in window && Notification.permission === "default") {
      try { Notification.requestPermission(); } catch (e) {}
    }
  }
  function notify(t) {
    if (!("Notification" in window) || Notification.permission !== "granted" || !document.hidden) return;
    try { new Notification("⏰ 타이머 완료", { body: t.title + " 완료!", tag: t.id }); } catch (e) {}
  }

  // ───────── screen wake lock ─────────
  var wakeLock = null, wakeWanted = false, wakePending = false;
  var wakeStatus = $("#wakeStatus") || el("span");
  function setWakeLock(want) {
    if (want === wakeWanted && (!want || wakeLock)) return;
    wakeWanted = want;
    if (!("wakeLock" in navigator)) { wakeStatus.textContent = ""; return; }
    if (want && !wakeLock && !wakePending && document.visibilityState === "visible") {
      wakePending = true;
      navigator.wakeLock.request("screen").then(function (l) {
        wakePending = false;
        if (!wakeWanted) { l.release(); return; }
        wakeLock = l;
        wakeStatus.textContent = "☀️ 화면 꺼짐 방지 중";
        l.addEventListener("release", function () { wakeLock = null; wakeStatus.textContent = ""; });
      }).catch(function () { wakePending = false; wakeStatus.textContent = ""; });
    } else if (!want && wakeLock) {
      wakeLock.release(); wakeLock = null; wakeStatus.textContent = "";
    }
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") tick();
  });

  // ───────── 설치한 앱에서 뒤로 가기로 꺼지기 전에 한 번 알림 ─────────
  // 꺼지면 알람을 울릴 수 없음. 타이머가 도는 동안 기록을 한 칸 더 쌓아 두고, 뒤로 가기로 그 칸이 빠지면 안내함.
  // 일반 브라우저에서는 뒤로 가기를 건드리지 않음
  var backHold = !!(history.state && history.state.hold), backTold = false, backHere = "", backNote = null;
  function guardBack() {
    if (!(navigator.standalone === true || matchMedia("(display-mode: standalone)").matches)) return;
    var run = timers.some(function (t) { return t.endAt && !t.done; });
    if (!run) hideBackNote();
    if (backHold) {
      backHere = location.href;
      if (!run) { backHold = false; history.back(); } // 다 끝났으면 쌓아 둔 칸을 빼서, 뒤로 가기 한 번에 꺼지게 되돌림
    } else if (run && !backTold && !(window.navigation ? navigation.canGoBack : history.length > 1)) {
      backHold = true; backHere = location.href;
      history.pushState({ hold: 1 }, "");
    }
  }
  function hideBackNote() { if (backNote) { backNote.remove(); backNote = null; } }
  window.addEventListener("popstate", function () {
    if (!backHere || (history.state && history.state.hold)) return;
    history.replaceState(history.state, "", backHere); // 보고 있던 음식 그대로
    backHere = "";
    if (!backHold) return;
    backHold = false; backTold = true;
    hideBackNote();
    backNote = el("div", "back-note");
    backNote.setAttribute("role", "alert");
    backNote.appendChild(el("strong", null, "앱을 끄면 알람이 안 울려요"));
    backNote.appendChild(el("span", null, "홈 버튼으로 나가면 울려요. 뒤로 가기를 한 번 더 누르면 꺼져요."));
    document.body.appendChild(backNote);
  });
  // 화면을 다시 만지면 계속 쓰는 것으로 보고 안내를 지우고 다시 준비함
  document.addEventListener("click", function () { if (backTold) { backTold = false; hideBackNote(); guardBack(); } }, true);

  // ───────── 타이머 고르기 (허브와 음식 페이지, #work가 있을 때만) ─────────
  function plain(title) { return title.replace(/^\S+\s/, ""); } // 맨 앞 이모지 제거
  function button(cls, text, fn, key) {
    var b = el("button", cls, text);
    b.type = "button";
    if (key) b.dataset.key = key;
    b.addEventListener("click", fn);
    return b;
  }

  // 음식 고르기 한 줄: 들어가는 만큼만 보이고 나머지만 "더보기"에. 고른 음식은 항상 보임
  function buildPick(nav, links) {
    var row = $(".pick-row", nav), pop = el("div", "pick-all"), all = button("pick-more", "더보기", function () { show(pop.hidden); });
    pop.id = "pickAll"; pop.hidden = true;
    all.setAttribute("aria-controls", "pickAll"); all.setAttribute("aria-label", "음식 더보기");
    row.appendChild(all); nav.appendChild(pop);
    function show(v) {
      if (v) {
        pop.textContent = "";
        [].forEach.call(links, function (a) { if (a.hidden) { var c = a.cloneNode(true); c.hidden = false; pop.appendChild(c); } });
      }
      pop.hidden = !v; all.setAttribute("aria-expanded", v ? "true" : "false");
    }
    function fit() {
      var i = links.length;
      [].forEach.call(links, function (a) { a.hidden = false; });
      all.hidden = true;
      if (row.scrollWidth <= row.clientWidth) return show(false);
      all.hidden = false;
      while (i-- > 1 && row.scrollWidth > row.clientWidth) if (!links[i].hasAttribute("aria-current")) links[i].hidden = true;
    }
    show(false);
    document.addEventListener("click", function (e) { if (!pop.hidden && !nav.contains(e.target)) show(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !pop.hidden) { show(false); all.focus(); } });
    window.addEventListener("resize", function () { fit(); if (!pop.hidden) show(true); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    return function () {
      var inside = pop.contains(document.activeElement);
      show(false); fit();
      var cur = $("[aria-current]", row);
      if (inside && cur) cur.focus({ preventScroll: true }); // 펼친 목록에서 골랐으면 고른 음식으로 초점을 옮김
    };
  }

  function buildPicker() {
    var work = $("#work"), nav = $("#chips"), tipBox = $("#foodTips"), page = window.START_FOOD;
    if (!work || !FOODS.length) return;
    var root = window.SITE_ROOT || "./";
    work.innerHTML =
      '<div class="dial"><svg viewBox="8 5 184 228" aria-hidden="true"><path d="M100 7C53 7 11 79 11 138a89 92 0 0 0 178 0C189 79 147 7 100 7Z"/></svg>' +
      '<div class="dial-text" aria-live="polite"><b id="dialTime"></b><small id="dialSub"></small></div></div>' +
      '<div><div class="opts" id="opts" role="group" aria-label="종류 선택"></div><div id="mods"></div><a class="mod sound-row" id="brandGo" hidden><span></span><span class="row-go">보기</span></a><a class="mod sound-row" href="' + root + 'settings/"><span>알람 소리<small>안 들리면 설정에서 확인해 보세요</small></span><span class="row-go">설정</span></a>' +
      '<button type="button" class="go" id="go">타이머 시작</button><p class="work-hint" id="workHint"></p></div>';
    // 음식 페이지의 메뉴는 foods.js에서 자동으로 만듦 (허브는 HTML에 있음)
    if (page) FOODS.concat([{ id: CUSTOM_ID, name: "직접 설정" }]).forEach(function (f) {
      var a = el("a", null, f.name);
      a.href = root + f.id + "/"; a.dataset.food = f.id;
      ($(".pick-row", nav) || nav).appendChild(a);
    });
    var chips = nav.querySelectorAll("a"), go = $("#go"), fitPick = nav.classList.contains("pick") ? buildPick(nav, chips) : null;
    var food, opt, on, descEl;
    var bagOpt; // 컵라면을 켜기 전에 고른 종류: 켜면 첫 시간(3분)을 고르고, 끄면 되돌림
    var minIn, secIn, nameIn, presetBtns = []; // 직접 설정 페이지에서만 사용

    function skipped(m) { return (opt.skip || []).indexOf(m.id) !== -1; }
    // 켜진 보정에 전용 문구가 있으면 그것을 씀 (컵라면)
    function swap(key) {
      var m = (food.modifiers || []).filter(function (m) { return m[key] && on[m.id] && !skipped(m); })[0];
      return m ? m[key] : "";
    }
    // 켜면 종류 이름 대신 시간으로 고르는 보정 (컵라면: 용기에 적힌 시간)
    function byTime() { return (food.modifiers || []).filter(function (m) { return m.byTime && on[m.id] && !skipped(m); })[0]; }
    function compute() {
      if (minIn) return { sec: num(minIn, 180) * 60 + num(secIn, 59), rest: 0 };
      var sec = opt.seconds, key = food.id + "|" + opt.label;
      (food.modifiers || []).forEach(function (m) { if (on[m.id] && !skipped(m)) { sec += m.seconds; key += "|" + m.id; } });
      sec = Math.max(5, sec);
      var rec = mine.times[key], my = rec && rec.sec && rec.sec !== sec ? rec : null; // 기본과 다른 내 시간이 있을 때만
      return { sec: my && !my.off ? my.sec : sec, base: sec, key: key, my: my, rest: opt.rest || 0 };
    }
    function refresh() {
      var c = compute(), diff = c.sec - opt.seconds;
      $("#dialTime").textContent = clock(c.sec + c.rest).replace(/^0/, "");
      $("#dialSub").textContent = c.my && !c.my.off ? "내 시간 · " + (c.rest ? "뜸 " + human(c.rest) + " 포함" : "기본 " + clock(c.base).replace(/^0/, ""))
        : c.rest ? "조리 " + human(c.sec) + " + 뜸 " + human(c.rest)
        : byTime() ? byTime().name
        : diff ? human(opt.seconds) + (diff > 0 ? " + " : " − ") + human(Math.abs(diff))
        : food.title;
      $("#workHint").textContent = c.rest ? "불을 끌 때 한 번, 뜸까지 끝나면 다시 알려 드려요." : swap("hint") || food.hint || "";
      drawMine(c);
    }
    // 내 시간이 있으면 보정 아래에 스위치를 둠: 끄면 기본 시간
    var mineRow = null;
    function drawMine(c) {
      if (c.my && mineRow && mineRow.isConnected && mineRow._for === c.key + c.my.sec) { mineRow.querySelector("input").checked = !c.my.off; return; }
      if (mineRow) mineRow.remove();
      mineRow = null;
      if (!c.my) return;
      var diff = c.my.sec - c.base;
      mineRow = modRow("내 시간으로 맞추기", "지난번 답에 맞춰 " + (diff > 0 ? "+" : "−") + human(Math.abs(diff)), !c.my.off, function (v) {
        readMine(); record(c.key).off = !v; saveMine(); refresh();
      });
      mineRow._for = c.key + c.my.sec;
      $("#mods").appendChild(mineRow);
    }
    function modRow(label, small, checked, fn) {
      var lab = el("label", "mod"), text = el("span", null, label), input = el("input");
      text.appendChild(el("small", null, small));
      input.type = "checkbox"; input.autocomplete = "off"; input.checked = checked;
      input.addEventListener("change", function () { fn(input.checked); });
      lab.appendChild(text); lab.appendChild(input);
      return lab;
    }
    // 직접 설정 페이지: 시간 입력, 자주 쓰는 시간, 이름
    function num(input, max) { return Math.min(max, Math.max(0, parseInt(input.value, 10) || 0)); }
    function refreshCustom() {
      var sec = compute().sec;
      $("#dialTime").classList.toggle("long", sec >= 3600); // 1시간부터는 글자를 줄임
      $("#dialTime").textContent = clock(sec).replace(/^0/, "");
      $("#dialSub").textContent = nameIn.value.trim() || "내 타이머";
      presetBtns.forEach(function (b) { b.setAttribute("aria-pressed", +b.dataset.sec === sec ? "true" : "false"); });
    }
    function drawCustom() {
      var form = $("#opts"), presets = el("div", "time-presets");
      form.className = "time-form"; form.setAttribute("aria-label", "시간 입력");
      function field(label, value, max) {
        var lab = el("label", "time-field"), input = el("input");
        input.type = "number"; input.inputMode = "numeric"; input.min = 0; input.max = max;
        input.value = value; input.autocomplete = "off";
        input.addEventListener("focus", function () { input.select(); });
        input.addEventListener("input", refreshCustom);
        input.addEventListener("change", function () { input.value = num(input, max); refreshCustom(); });
        lab.appendChild(input); lab.appendChild(el("span", null, label));
        form.appendChild(lab);
        return input;
      }
      minIn = field("분", 5, 180); secIn = field("초", 0, 59);
      [60, 180, 300, 600, 900, 1800].forEach(function (s) {
        var b = button("", human(s), function () { minIn.value = Math.floor(s / 60); secIn.value = s % 60; refreshCustom(); });
        b.dataset.sec = s; presetBtns.push(b); presets.appendChild(b);
      });
      form.appendChild(presets);
      nameIn = el("input", "time-name");
      nameIn.type = "text"; nameIn.maxLength = 30; nameIn.autocomplete = "off";
      nameIn.placeholder = "이름 (선택) · 예: 밥 뜸 들이기"; nameIn.setAttribute("aria-label", "타이머 이름 (선택)");
      nameIn.addEventListener("input", refreshCustom);
      form.appendChild(nameIn);
      $("#workHint").textContent = "분은 180까지 넣을 수 있어요.";
      refreshCustom();
    }
    function drawChoices(focus) {
      var opts = $("#opts"), cup = byTime();
      opts.textContent = "";
      food.options.forEach(function (o) {
        var b = button("", null, function () { opt = o; drawOptions(true); });
        var name = el("span", "opt-name", cup ? human(o.seconds + cup.seconds) : o.label);
        if (o === opt && o.desc) { descEl = el("small", null, swap("desc") || o.desc); name.appendChild(descEl); }
        b.appendChild(name);
        if (!cup) b.appendChild(el("span", "opt-time", human(o.seconds + (o.rest || 0))));
        b.setAttribute("aria-pressed", o === opt ? "true" : "false");
        opts.appendChild(b);
        if (focus && o === opt) b.focus({ preventScroll: true });
      });
    }
    function drawOptions(focus) {
      var mods = $("#mods");
      mods.textContent = "";
      drawChoices(focus);
      (food.modifiers || []).forEach(function (m) {
        if (skipped(m)) return;
        mods.appendChild(modRow(m.label, m.small || (m.seconds > 0 ? "+" : "−") + human(Math.abs(m.seconds)), on[m.id], function (v) { on[m.id] = v; if (m.byTime) { if (v) { bagOpt = opt; opt = food.options[0]; } else opt = bagOpt || opt; drawChoices(); } else if (descEl) descEl.textContent = swap("desc") || opt.desc; refresh(); }));
      });
      refresh();
    }
    function drawTips() {
      var tips = food.tips || [];
      tipBox.textContent = "";
      tipBox.hidden = !tips.length;
      tipBox.appendChild(el("h2", null, food.name + ", 알아두면 좋아요"));
      (page ? tips : tips.slice(0, 3)).forEach(function (t, i) {
        var d = el("details"), p = el("p");
        p.innerHTML = t.a; d.open = !!page && i === 0; // 허브는 모두 접어 둠
        d.appendChild(el("summary", null, t.q)); d.appendChild(p);
        tipBox.appendChild(d);
      });
      if (page) return;
      var more = el("a", "tips-more", food.name + " 팁과 시간표 모두 보기");
      more.href = root + food.id + "/#foodTips";
      tipBox.appendChild(more);
    }
    // 제품별 시간표가 있는 음식: 표로 바로 가는 줄
    function drawBrands() {
      var a = $("#brandGo"), b = food.brands, s = a.firstChild;
      a.hidden = !b;
      if (!b) return;
      a.href = (page ? "" : root + food.id + "/") + "#brands";
      s.textContent = b[0]; s.appendChild(el("small", null, b[1]));
    }
    function pick(id) {
      var custom = page === CUSTOM_ID;
      food = custom ? { id: CUSTOM_ID } : findFood(id) || FOODS[0];
      if (!custom) {
        opt = food.options.filter(function (o) { return o.default; })[0] || food.options[0]; // 기본 선택 표시가 없으면 첫 번째
        on = {};
        (food.modifiers || []).forEach(function (m) { on[m.id] = !!m.default; });
      }
      for (var i = 0; i < chips.length; i++) {
        if (chips[i].dataset.food === food.id) {
          chips[i].setAttribute("aria-current", page ? "page" : "true");
        } else chips[i].removeAttribute("aria-current");
      }
      if (fitPick) fitPick();
      if (custom) return drawCustom();
      drawBrands(); drawOptions(); drawTips();
    }

    if (!page) nav.addEventListener("click", function (e) {
      var a = e.target.closest("a");
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; // 새 탭으로 열기는 그대로
      e.preventDefault();
      pick(a.dataset.food);
      if (history.replaceState) history.replaceState(history.state, "", "#" + food.id);
    });
    go.addEventListener("click", function () {
      var c = compute(), n = 1, title;
      var base = minIn ? "⏱️ " + (nameIn.value.trim() || "내 타이머") : food.emoji + " " + food.name + " · " + (byTime() ? byTime().name + " " + human(c.sec) : opt.label);
      if (c.sec <= 0) return minIn.focus();
      title = base;
      while (timers.some(function (t) { return t.title === title; })) title = base + " " + (++n);
      addTimer(food.id, title, c.sec + c.rest, c.rest, minIn ? null : {
        key: c.key, food: food.id, label: swap("name") || opt.label.split(" (")[0], cook: c.sec, plan: c.sec, base: c.base, noLess: !!food.noLess, rest: c.rest
      });
      // 두 번 눌림 방지
      go.disabled = true; go.textContent = "시작했어요";
      if (dock) dock.root.inert = true;
      setTimeout(function () {
        go.disabled = false; go.textContent = "타이머 시작";
        if (dock) dock.root.inert = false;
      }, 900);
    });
    if (!page) window.addEventListener("hashchange", function () { if (location.hash.slice(1) !== food.id) pick(location.hash.slice(1)); });

    if (page !== CUSTOM_ID) redrawPicker = function () { drawOptions(); };
    pick(page || location.hash.slice(1));
    // 허브의 "모두 보기"로 왔을 때: 팁은 방금 만들어졌으므로 직접 이동 (새로고침·뒤로 가기는 브라우저가 기억한 위치 유지)
    var nav0 = window.performance && performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    var spot = location.hash === "#foodTips" ? !tipBox.hidden && tipBox : location.hash === "#brands" && $("#brands");
    if (page && spot && (!nav0 || nav0.type === "navigate")) spot.scrollIntoView();
  }

  // ───────── 제품별 시간표: 줄마다 시작 버튼 (tr의 data-sec·data-name, 뜸은 data-rest) ─────────
  function buildBrands() {
    var food = findFood(window.START_FOOD);
    document.querySelectorAll(".brand-time").forEach(function (table) {
      table.querySelector("thead tr").appendChild(el("th")).setAttribute("aria-label", "타이머");
      table.querySelectorAll("tr[data-sec]").forEach(function (tr) {
        var sec = +tr.dataset.sec, rest = +tr.dataset.rest || 0, name = tr.dataset.name, b = el("button", "brand-go", "시작");
        b.type = "button";
        b.setAttribute("aria-label", name + " " + human(sec + rest) + " 타이머 시작");
        b.addEventListener("click", function () {
          var base = food.emoji + " " + food.name + " · " + name, title = base, n = 1;
          while (timers.some(function (t) { return t.title === title; })) title = base + " " + (++n);
          addTimer(food.id, title, sec + rest, rest, null);
          b.disabled = true; b.textContent = "켜짐"; // 두 번 눌림 방지
          setTimeout(function () { b.disabled = false; b.textContent = "시작"; }, 900);
        });
        tr.appendChild(el("td")).appendChild(b);
      });
    });
  }

  // ───────── 진행 중 타이머 막대 ─────────
  function buildDock() {
    var shade = el("div", "dock-shade"), root = el("section", "dock");
    var sheet = el("div", "dock-sheet"), bar = el("div", "dock-bar");
    root.id = "dock";
    root.setAttribute("aria-label", "진행 중인 타이머");
    sheet.id = "dockSheet";
    root.appendChild(sheet); root.appendChild(bar);
    document.body.appendChild(shade); document.body.appendChild(root);
    var opened = false, drawn = null, order = [];
    var rows = []; // 펼친 목록의 줄: 타이머, 또는 방금 지운 자리 { gone: 타이머, undo, at, until, height }

    function rank(t) { var r = remainingOf(t); return t.done ? -1 : t.endAt ? r : 1e6 + r; }
    function shortName(t) {
      var s = plain(t.title), i = t.food === CUSTOM_ID ? -1 : s.indexOf(" · ");
      if (i < 0) return s;
      var no = (s.match(/ \d+$/) || [""])[0]; // 같은 타이머 번호
      return s.slice(i + 3).split(/ [·(]/)[0].replace(/ \d+$/, "") + no;
    }
    function timeText(t) { return t.done ? "완료" : clock(remainingOf(t)).replace(/^0/, ""); }
    function ended(t) {
      var min = Math.floor((Date.now() - (t.endedAt || t.doneAt || Date.now())) / 60000);
      return min < 1 ? "다 됐어요" : min < 60 ? min + "분 전에 끝남" : "한참 전에 끝남";
    }
    function phase(t, short) {
      if (t.done) return ended(t);
      if (!t.endAt) return "멈춤";
      if (t.rest > 0) return t.restDone ? (short ? "불 끄고 뜸" : "불을 끄고 뚜껑을 덮어 뜸 들이는 중") : (short ? "불 끄기 " : "불 끄기까지 ") + clock(remainingOf(t) - t.rest).replace(/^0/, "");
      return "";
    }
    function live(node, t, fn) { node._live = function () { var s = fn(t); if (node.textContent !== s) node.textContent = s; }; node.classList.add("live"); node._live(); return node; }
    function open(v) {
      if (v) held = null;
      opened = false; sort(); rows = order.slice(); // 목록을 열 때의 순서를 정한 뒤 고정
      opened = v; draw();
      var f = v ? sheet.querySelector("button") : bar.querySelector("button");
      if (f) f.focus({ preventScroll: true });
    }
    // 목록이 아래에서 올라오고 아래로 내려가게 보여 줌 (끌어내릴 수 있다는 표시)
    var closing = false;
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function move(node, from, to, ms, ease) { if (!still && node.animate) return node.animate([from, to], { duration: ms, easing: ease || "ease-out", fill: "forwards" }); }
    // 끌다가 놓은 순간의 손가락 속도(px/ms)에서 시작해 남은 거리를 부드럽게 마저 감 (길어도 0.5초)
    function glide(left, speed) {
      left = Math.max(1, left);
      var ms = Math.round(Math.min(500, Math.max(120, 2 * left / Math.max(speed, .01))));
      // 곡선의 처음 기울기를 손가락 속도에 맞춤: 천천히 놓았을 때 갑자기 튀어 나가지 않게
      return { ms: ms, ease: "cubic-bezier(.33," + (.33 * Math.min(2, Math.max(0, speed * ms / left))).toFixed(3) + ",.67,1)" };
    }
    // 최근 0.1초 동안의 손가락 속도 (아래로 내리면 +)
    function speedOf(path) {
      var now = Date.now(), p = path.filter(function (p) { return now - p[0] < 100; });
      return p.length > 1 ? (p[p.length - 1][1] - p[0][1]) / Math.max(1, now - p[0][0]) : 0;
    }
    function slide(v, speed, dy) {
      var down = { transform: "translateY(100%)" }, flat = { transform: "translateY(0)" };
      if (closing) return;
      function stop(a) { if (a) setTimeout(function () { a.cancel(); }, 260); }
      if (v) {
        open(true);
        stop(move(root, down, flat, 240)); stop(move(shade, { opacity: 0 }, { opacity: 1 }, 240));
        return;
      }
      closing = true;
      var g = speed === undefined ? { ms: 180 } : glide(root.offsetHeight - dy, speed), ms = g.ms, ease = g.ease;
      var a = move(root, { transform: root.style.transform || "translateY(0)" }, down, ms, ease);
      var b = move(shade, { opacity: shade.style.opacity || 1 }, { opacity: 0 }, ms, ease);
      setTimeout(function () {
        closing = false;
        root.style.transition = "none"; root.style.transform = shade.style.opacity = "";
        open(false);
        if (a) a.cancel();
        if (b) b.cancel();
        stop(move(root, down, flat, 160));
        setTimeout(function () { root.style.transition = ""; }, 0);
      }, a ? ms : 0);
    }
    function stopBtn(t, remove) { return button("pill main", t.ack ? "확인" : "알람 끄기", function (e) { if (remove) remove(t, e); else removeTimer(t.id); }, "main" + t.id); }
    function pauseBtn(t) { return button("pill main" + (t.endAt ? "" : " resume"), t.endAt ? "일시정지" : "계속", function () { togglePause(t); }, "main" + t.id); }

    // 그려진 모양이 바뀌어야 할 때만 다시 그림 (숫자는 매번 갱신)
    function state() {
      var first = soonest();
      return askState() + opened + "|" + (opened || !fresh() ? "" : added.id) + "|" + !!wakeLock + "|" + (opened && mixed()) + "|" + (first ? first.id : "") + "|" + (opened ? rows : order).map(function (t) {
        if (t.gone) return "x" + t.gone.id;
        return t.id + (t.done ? (t.ack ? "a" : "d") : t.endAt ? "r" : "p") + (remainingOf(t) <= 30 ? "s" : "") + (t.restDone ? "h" : "");
      }).join();
    }
    // 방금 켰는데 막대의 두 줄에 안 나오는 타이머 (셋째 이후)
    function fresh() {
      if (!added || Date.now() >= added.until) return null;
      return order.slice(2).filter(function (t) { return t.id === added.id && !t.done; })[0] || null;
    }
    // 가장 먼저 끝날 타이머 (2개 이상일 때만 표시)
    function soonest() {
      if (order.length < 2) return null;
      return order.filter(function (t) { return !t.done && t.endAt; }).sort(function (a, b) { return rank(a) - rank(b); })[0] || null;
    }
    // 끝나는 순서와 다르게 놓여 있을 때만 "시간순" 버튼이 보임
    function mixed() { return order.some(function (t, i) { return i && rank(order[i - 1]) > rank(t); }); }
    // 목록에서 지우면 그 자리를 5초 동안 남겨 둠 (아래 줄이 올라와 잘못 눌리지 않게, 되돌릴 수 있게)
    function removeRow(t, e) {
      var i = rows.indexOf(t), now = Date.now();
      if (i >= 0) rows[i] = { gone: t, undo: !t.done, at: now, until: now + 5000, height: e.currentTarget.closest(".sheet-item").offsetHeight };
      removeTimer(t.id);
    }
    function restore(r) {
      if (Date.now() - r.at < 600) return; // 삭제를 두 번 누른 것은 되돌리기로 보지 않음
      sync();
      rows[rows.indexOf(r)] = r.gone;
      timers.push(r.gone);
      save(); tick();
    }
    // 누르는 중에 다른 타이머가 그 자리로 올라오지 않게 함: 펼친 목록은 열 때의 순서 그대로, 막대는 누른 뒤 5초 동안 그대로
    var held = null; // 막대에서 방금 누른 타이머 { id, until }
    function hold(t) { held = { id: t.id, until: Date.now() + 5000 }; }
    function sort() {
      order = timers.slice().sort(function (a, b) { return rank(a) - rank(b); });
      syncAsks();
      if (opened) {
        rows = rows.filter(function (r) { return r.gone ? Date.now() < r.until || (askFor(r.gone) && !fading(askFor(r.gone))) : order.indexOf(r) >= 0; });
        rows = rows.concat(order.filter(function (t) { return rows.indexOf(t) < 0; }));
        order = rows.filter(function (r) { return !r.gone; });
      } else if (held && order.length && !order[0].done) { // 끝난 타이머는 기다리지 않고 바로 보여 줌
        var t = order.filter(function (t) { return t.id === held.id; })[0];
        if (t && Date.now() < held.until) { order.splice(order.indexOf(t), 1); order.unshift(t); }
      }
    }

    // 끝난 요리가 어땠는지 물어봄. 다른 타이머가 도는 동안에는 막대 위에 작은 버튼(chip)만 띄우고, 누르면 펼침. 모두 끝나면 바로 펼쳐 보임
    var asks = [], askOpen = false, askFold = false; // askOpen: 타이머가 도는 중에 펼침, askFold: 모두 끝난 뒤 접어 둠
    // { a: 물어볼 것, res: 답한 결과 { text, prev, at } }
    var say = el("p", "dock-say"); // 화면 읽기 프로그램에 답한 결과를 알림
    say.setAttribute("role", "status");
    document.body.appendChild(say);
    // 작은 버튼: 막 끝났을 때 6초 동안은 음식 이름, 그 뒤 짧은 문구로 줄어듦
    var chip = button("ask-chip", null, function () {
      if (Date.now() < guard) return;
      if (order.length) askOpen = true; else askFold = false;
      changed("askline");
    });
    chip.hidden = true;
    document.body.appendChild(chip);
    function chipText() {
      var wait = waiting();
      if (opened || askShown() || !wait.length || (order.length && order[0].done && !order[0].ack)) return "";
      return Date.now() - wait[0].a.at < 6000 ? wait[0].a.label + askText(wait[0].a) : "요리 어땠어요?";
    }
    function drawChip() {
      var text = chipText(), n = waiting().length;
      chip.hidden = !text;
      document.body.classList.toggle("has-chip", !!text);
      if (!text) return;
      chip.textContent = "";
      chip.appendChild(el("span", null, text));
      if (n > 1) chip.appendChild(el("b", null, n));
      chip.setAttribute("aria-label", text + (n > 1 ? " 물어볼 요리 " + n + "개" : "") + " 답하기");
    }
    function askShown() { return !opened && (order.length ? askOpen : !askFold); }
    function fading(x) { return x.res && Date.now() - x.res.at >= 5000; }
    // 새로 물어볼 것은 맨 위에 넣어서 아래에 있는 버튼이 움직이지 않게 함. 답한 자리는 모두 답할 때까지 그대로 둠
    function syncAsks() {
      var list = pendingAsks();
      asks = asks.filter(function (x) { return x.res || list.some(function (a) { return a.id === x.a.id; }); });
      list.slice().reverse().forEach(function (a) { if (!asks.some(function (x) { return x.a.id === a.id; })) asks.unshift({ a: a }); });
      if (!opened && (asks.every(fading) || !askShown())) asks = asks.filter(function (x) { return !fading(x); });
      if (!asks.length) askOpen = false;
      if (!asks.length || order.length) askFold = false;
    }
    function waiting() { return asks.filter(function (x) { return !x.res; }); }
    function askState() { return askOpen + "" + askFold + chipText() + asks.map(function (x) { return x.a.id + (x.res ? "!" : "?"); }).join() + "|"; }
    function askFor(t) { return asks.filter(function (x) { return x.a.id === t.id; })[0]; }
    // 전에 답한 적이 있는 음식은 "이번엔"을 붙여, 답한 질문이 다시 나온 것으로 보이지 않게 함
    function askText(a) {
      var rec = mine.times[a.key];
      return rec && rec.less + rec.good + rec.more ? ", 이번엔 어땠어요?" : ", 어땠어요?";
    }
    function askBtns(x) {
      var tea = x.a.food === "tea", btns = el("div", "ask-btns");
      btns.setAttribute("role", "group"); btns.setAttribute("aria-label", x.a.label + askText(x.a));
      [[-1, tea ? "연했어요" : "덜 익었어요"], [0, "딱 좋아요"], [1, tea ? "진했어요" : "너무 익었어요"]].forEach(function (c) {
        btns.appendChild(button("pill", c[1], function () {
          if (x.res) return;
          var res = answer(x.a, c[0]);
          x.res = { text: res.text, prev: res.prev, at: Date.now() };
          say.textContent = x.a.label + ": " + res.text;
          changed("undo" + x.a.id);
        }, "ask" + c[0] + x.a.id));
      });
      return btns;
    }
    function changed(focusKey) {
      if (redrawPicker) redrawPicker();
      draw();
      var f = root.querySelector('[data-key="' + focusKey + '"]');
      if (f) f.focus({ preventScroll: true });
    }
    function undoBtn(x) {
      return button("sheet-undo", "되돌리기", function () {
        if (Date.now() - x.res.at < 600) return; // 답을 두 번 누른 것은 되돌리기로 보지 않음
        unanswer(x.a, x.res.prev);
        x.res = null; say.textContent = "답을 되돌렸어요";
        changed("ask0" + x.a.id);
      }, "undo" + x.a.id);
    }
    function askItem(x, hint) {
      var item = el("div", "ask-item"), head = el("div", "ask-head"), text = el("div");
      text.appendChild(el("strong", null, x.a.label + (x.res ? "" : askText(x.a))));
      if (x.res) text.appendChild(el("span", null, x.res.text));
      else if (x.a.late) text.appendChild(el("small", null, "알람 때 바로 건졌다면 답해 주세요"));
      else if (hint) text.appendChild(el("small", null, HINT));
      else if (opened && !answered()) text.appendChild(el("small", null, KEPT)); // 펼친 목록에는 아래 안내 줄이 없음
      head.appendChild(text);
      head.appendChild(x.res ? undoBtn(x) : button("ask-close", "건너뛰기", function () {
        skipAsk(x.a); guard = Date.now() + 500; if (redrawPicker) redrawPicker(); draw(); // 다른 질문이 그 자리로 올 수 있음
      }, "skip" + x.a.id));
      item.appendChild(head);
      if (x.res) item.classList.add("answered"); else item.appendChild(askBtns(x));
      return item;
    }
    var KEPT = "답은 이 기기에만 저장돼요";
    var HINT = "맛보고 누르면 다음 시간을 맞춰요";
    function drawAsk() {
      if (!askShown() || !asks.length) return;
      var many = order.length || asks.length > 1, list = el("div", "ask-list"); // 하나만 물어볼 때는 접는 줄이 필요 없음
      if (many) {
        var line = button("dock-rest ask-line", null, function () {
          if (order.length) askOpen = false; else askFold = true;
          draw();
          if (!chip.hidden) chip.focus({ preventScroll: true });
        }, "askline");
        line.appendChild(el("span", "dock-next", HINT)); line.appendChild(el("span", "dock-all", "접기"));
        bar.appendChild(line);
      }
      asks.forEach(function (x) { list.appendChild(askItem(x, !many)); });
      if (!answered()) list.appendChild(el("small", "ask-note", KEPT));
      bar.appendChild(list);
    }

    function draw() {
      sort();
      var empty = !order.length && !(opened && rows.length);
      if (empty) opened = false;
      drawn = state();
      var act = document.activeElement, key = act && root.contains(act) ? act.dataset.key : null;
      sheet.textContent = "";
      if (!lift) bar.textContent = ""; // 끌어 올리는 중에는 손가락이 닿아 있는 버튼을 지우지 않음 (지우면 끌기가 끊김)
      var asking = empty && asks.length > 0 && askShown();
      drawChip();
      root.hidden = empty && !asking;
      root.setAttribute("aria-label", asking ? "조리 결과 묻기" : "진행 중인 타이머");
      shade.hidden = sheet.hidden = !opened;
      bar.hidden = opened;
      document.body.classList.toggle("has-dock", !root.hidden);
      if (empty) {
        root.classList.remove("ringing");
        if (asking) drawAsk();
        document.body.style.setProperty("--dock", root.offsetHeight + "px");
        return;
      }
      root.classList.toggle("ringing", !opened && order[0].done && !order[0].ack);
      if (opened) drawSheet(); else drawBar();
      if (!opened) document.body.style.setProperty("--dock", root.offsetHeight + "px");
      if (key) { var again = root.querySelector('[data-key="' + key + '"]'); if (again) again.focus({ preventScroll: true }); }
    }
    // 막대의 버튼이 막 바뀐 순간에 눌린 것은 무시 (알람 끄기를 두 번 누르거나, 누르려는 순간 다른 알람이 울릴 때)
    var guard = 0, rang = null;
    bar.addEventListener("click", function (e) { if (Date.now() < guard) { e.stopPropagation(); e.preventDefault(); } }, true);
    // 막대 위쪽 띠(화살표 둘레, 막대 밖 14px까지, 첫 줄보다 위)를 눌러도 목록이 열림. 버튼 사이 빈 곳은 제외
    bar.addEventListener("click", function (e) {
      if (e.target === bar && order.length && !lift && !closing && Date.now() >= guard && e.clientY < bar.firstElementChild.getBoundingClientRect().top) slide(true);
    });
    function drawBar() {
      var t = order[0], next = order[1], news = fresh(), ringing = t.done && !t.ack;
      if (!ringing) drawAsk(); // 알람이 울리는 동안에는 알람 끄기만
      if (ringing && rang !== t.id) { rang = t.id; guard = Math.max(guard, Date.now() + 500); }
      if (next && (ringing || !askShown())) { // 질문을 펼친 동안에는 먼저 끝날 타이머만 남김
        var rest = button("dock-rest", null, function () { slide(true); }, "rest"), ls = el("span", "dock-next");
        // 순서 표시: 끝났거나 멈춘 것은 시간 자리에 "완료"·"멈춤"이 나오므로 붙이지 않음
        ls.appendChild(live(el("span", "dock-turn"), news || next, function (n) { return news ? "추가됨" : n.done || !n.endAt ? "" : rank(t) > rank(n) ? "먼저 끝남" : "다음"; }));
        ls.appendChild(document.createTextNode(" " + shortName(news || next) + " "));
        ls.appendChild(live(el("b"), news || next, function (t) { return (t.done || t.endAt ? "" : "멈춤 ") + timeText(t); }));
        if (order.length > 2 && !news) ls.appendChild(document.createTextNode(" 외 " + (order.length - 2) + "개"));
        rest.appendChild(ls); rest.appendChild(el("span", "dock-all", "모두 보기"));
        bar.appendChild(rest);
      }
      var main = button("dock-open" + (next || bar.firstChild ? "" : " solo") + (t.done || t.endAt ? "" : " paused") + (t.done ? " done" : t.restDone && t.rest ? " resting" : ""), null, function () { slide(true); }, "open");
      main.setAttribute("aria-haspopup", "dialog");
      var name = el("span", "dock-name");
      name.appendChild(el("span", null, ringing ? plain(t.title) : shortName(t)));
      name.appendChild(live(el("small"), t, function (t) { return phase(t, true) || (next && rank(t) <= rank(next) ? "먼저 끝남" : "눌러서 조절"); }));
      main.appendChild(live(el("b", "dock-time"), t, timeText));
      main.appendChild(name);
      bar.appendChild(main);
      bar.appendChild(t.done ? stopBtn(t, function () { guard = Date.now() + 700; removeTimer(t.id); }) : button("pill" + (t.endAt ? "" : " resume"), t.endAt ? "일시정지" : "계속", function () { hold(t); togglePause(t); }, "main" + t.id));
      bar.appendChild(button("pill", "+30초", function () { hold(t); addTime(t, 30); }, "plus" + t.id));
    }
    function drawSheet() {
      var head = el("div", "sheet-head"), title = el("strong", null, order.length ? "타이머 " + order.length + "개" : "모두 끝났어요");
      if (wakeLock) title.appendChild(el("small", null, "화면 꺼짐 방지 중"));
      var grip = button("sheet-grip", null, function () { slide(false); }, "close"); // 아래 화살표: 누르거나 끌어서 접음
      grip.setAttribute("aria-label", "타이머 목록 접기");
      head.appendChild(grip);
      head.appendChild(title);
      if (mixed()) head.appendChild(button("sheet-sort", "시간순", function () { open(true); }, "sort"));
      sheet.appendChild(head);
      var first = soonest();
      rows.forEach(function (t) {
        if (t.gone) {
          var gap = el("div", "sheet-item sheet-gone");
          gap.style.height = t.height + "px";
          var x = askFor(t.gone);
          if (x) { // 방금 끈 자리에서 바로 물어봄
            gap.className = "sheet-item sheet-ask";
            gap.appendChild(askItem(x));
            sheet.appendChild(gap);
            return;
          }
          gap.appendChild(el("span", null, shortName(t.gone) + (t.undo ? " 삭제했어요" : " 알람을 껐어요")));
          if (t.undo) gap.appendChild(button("sheet-undo", "되돌리기", function () { restore(t); }, "del" + t.gone.id));
          sheet.appendChild(gap);
          return;
        }
        var item = el("div", "sheet-item" + (t === first ? " first" : "") + (t.done ? " done" : !t.endAt ? " paused" : t.restDone && t.rest ? " resting" : ""));
        var top = el("div", "sheet-top"), name = el("span", "sheet-name", plain(t.title)), ctl = el("div", "sheet-ctl");
        name.appendChild(live(el("small"), t, function (t) { return phase(t) || (t === first ? "먼저 끝남" : ""); }));
        top.appendChild(live(el("b", "dock-time"), t, timeText));
        top.appendChild(name);
        top.appendChild(button("sheet-del", "삭제", function (e) { removeRow(t, e); }, "del" + t.id));
        var minus = button("pill", "−30초", function () { addTime(t, -30); }, "minus" + t.id);
        minus.disabled = t.done || remainingOf(t) <= 30;
        ctl.appendChild(minus);
        ctl.appendChild(t.done ? stopBtn(t, removeRow) : pauseBtn(t));
        ctl.appendChild(button("pill", "+30초", function () { addTime(t, 30); }, "plus" + t.id));
        item.appendChild(top); item.appendChild(ctl);
        sheet.appendChild(item);
      });
      if (order.length > 1) sheet.appendChild(button("sheet-clear", "모두 삭제", function () {
        if (!confirm("진행 중인 타이머를 포함해 모든 타이머를 삭제할까요?")) return;
        timers = []; save(); tick();
      }, "clear"));
    }

    // 아래로 끌어 접기: 윗줄은 언제나, 목록은 맨 위까지 올라와 있을 때만
    var drag = null;
    function dragStart(y, byPointer) { if (!closing) drag = { y: y, dy: 0, at: Date.now(), on: false, byPointer: byPointer, path: [[Date.now(), y]] }; }
    function dragMove(y) {
      var dy = y - drag.y, now = Date.now();
      drag.path = drag.path.filter(function (p) { return now - p[0] < 100; }).concat([[now, y]]);
      if (!drag.on) {
        if (dy < -8) { drag = null; return; } // 위로 미는 것은 화면 내리기
        if (dy < 8) return;
        drag.on = true; root.style.transition = "none";
      }
      drag.dy = Math.max(0, dy);
      root.style.transform = "translateY(" + drag.dy + "px)";
      shade.style.opacity = Math.max(0, 1 - drag.dy / root.offsetHeight);
    }
    function dragEnd(cancelled) {
      var d = drag;
      drag = null;
      if (!d || !d.on) return;
      if (!cancelled && (d.dy > 90 || (d.dy > 30 && d.dy / (Date.now() - d.at) > .5))) {
        slide(false, speedOf(d.path), d.dy);
        return;
      }
      root.style.transition = root.style.transform = shade.style.opacity = "";
    }
    // 막대를 위로 끌어 올려 열기: 목록이 손가락을 따라 올라옴
    var lift = null;
    bar.addEventListener("pointerdown", function (e) {
      if (e.button === 0 && e.isPrimary && !closing && !lift && order.length && !e.target.closest(".ask-list")) lift = { id: e.pointerId, y: e.clientY, up: 0, gap: 0, on: false, path: [[Date.now(), e.clientY]] };
    });
    window.addEventListener("pointermove", function (e) {
      if (!lift || e.pointerId !== lift.id) return;
      var up = lift.y - e.clientY, now = Date.now();
      if (!lift.on) {
        if (up < -8) { lift = null; return; }
        if (up < 8) return;
        var h = root.offsetHeight;
        lift.on = true;
        open(true);
        lift.gap = Math.max(0, root.offsetHeight - h);
        root.style.transition = "none";
        try { root.setPointerCapture(e.pointerId); } catch (err) {}
      }
      lift.path = lift.path.filter(function (p) { return now - p[0] < 100; }).concat([[now, e.clientY]]);
      lift.up = Math.min(lift.gap, Math.max(0, up));
      root.style.transform = "translateY(" + (lift.gap - lift.up) + "px)";
      shade.style.opacity = lift.gap ? lift.up / lift.gap : 1;
    });
    function liftEnd(cancelled) {
      var l = lift;
      lift = null;
      if (!l || !l.on) return;
      guard = Date.now() + 300; // 끌기가 끝나며 따라오는 클릭은 무시
      var speed = -speedOf(l.path), at = l.gap - l.up;
      var up = !cancelled && speed > -.3 && (l.up > Math.min(60, l.gap / 2) || (l.up > 20 && speed > .5));
      var g = up ? glide(at, speed) : { ms: 160 }, to = up ? 0 : l.gap;
      var a = move(root, { transform: "translateY(" + at + "px)" }, { transform: "translateY(" + to + "px)" }, g.ms, g.ease);
      var b = move(shade, { opacity: shade.style.opacity || 1 }, { opacity: up ? 1 : 0 }, g.ms, g.ease);
      closing = true;
      setTimeout(function () {
        closing = false;
        root.style.transform = shade.style.opacity = "";
        if (!up) open(false);
        if (a) a.cancel();
        if (b) b.cancel();
        setTimeout(function () { root.style.transition = ""; }, 0);
      }, a ? g.ms : 0);
    }
    window.addEventListener("pointerup", function (e) { if (lift && e.pointerId === lift.id) liftEnd(); });
    window.addEventListener("pointercancel", function (e) { if (lift && e.pointerId === lift.id) liftEnd(true); });
    sheet.addEventListener("pointerdown", function (e) {
      if (e.button === 0 && e.target.closest(".sheet-head")) dragStart(e.clientY, true);
    });
    sheet.addEventListener("pointermove", function (e) {
      if (!drag || !drag.byPointer) return;
      var was = drag.on;
      dragMove(e.clientY);
      if (drag && drag.on && !was) sheet.setPointerCapture(e.pointerId);
    });
    window.addEventListener("pointerup", function () { if (drag && drag.byPointer) dragEnd(); });
    window.addEventListener("pointercancel", function () { if (drag && drag.byPointer) dragEnd(true); });
    sheet.addEventListener("touchstart", function (e) {
      if (drag && !drag.byPointer) dragEnd(true);
      if (e.touches.length === 1 && sheet.scrollTop <= 0 && !e.target.closest(".sheet-head")) dragStart(e.touches[0].clientY, false);
    }, { passive: true });
    sheet.addEventListener("touchmove", function (e) {
      if (!drag || drag.byPointer) return;
      if (e.cancelable && e.touches[0].clientY - drag.y > 3) e.preventDefault();
      dragMove(e.touches[0].clientY);
    }, { passive: false });
    sheet.addEventListener("touchend", function () { if (drag && !drag.byPointer) dragEnd(); });
    sheet.addEventListener("touchcancel", function () { if (drag && !drag.byPointer) dragEnd(true); });
    // 목록을 만지는 동안에는 지운 자리가 사라지지 않게 미룸
    sheet.addEventListener("pointerdown", function () {
      rows.forEach(function (r) { if (r.gone) r.until = Math.max(r.until, Date.now() + 5000); });
    });
    shade.addEventListener("click", function () { slide(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && opened) slide(false); });
    return {
      root: root,
      update: function () {
        if (!drag && !lift) sort(); // 끌고 있는 동안에는 다시 그리지 않음
        if (!drag && !lift && state() !== drawn) { draw(); return; }
        var n = root.querySelectorAll(".live");
        for (var i = 0; i < n.length; i++) n[i]._live();
      }
    };
  }

  // ───────── boot ─────────
  var BASE_TITLE = document.title;
  // 음식 페이지·custom 헤더에 "홈으로" 버튼 추가 (허브에서는 표시 안 함)
  (function () {
    var hero = $(".hero");
    if (!hero || !window.SITE_ROOT || window.SITE_ROOT === "./") return;
    var home = el("a", "home-btn", "← 홈");
    home.href = window.SITE_ROOT;
    home.setAttribute("aria-label", "요리 타이머 홈으로 이동");
    hero.insertBefore(home, hero.firstChild);
  })();

  // 맨 위로 올라가는 버튼 (모든 페이지에 자동 추가)
  (function () {
    var topBtn = el("button", "to-top", "↑");
    topBtn.type = "button";
    topBtn.hidden = true;
    topBtn.setAttribute("aria-label", "맨 위로 이동");
    document.body.appendChild(topBtn);

    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    topBtn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    });

    var ticking = false;
    function update() {
      ticking = false;
      topBtn.hidden = (window.pageYOffset || document.documentElement.scrollTop) < 300;
    }
    window.addEventListener("scroll", function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    update();
  })();
  sync();
  dock = buildDock();
  buildPicker();
  buildBrands();
  buildInstall();
  // 설정 페이지: 알람 소리 고르기(#soundList), 지금 소리 이름(#soundName), 들어 보기(#soundTest)
  (function () {
    var list = $("#soundList"), name = $("#soundName"), test = $("#soundTest"), hint = $("#soundHint"), idle = hint && hint.textContent, trying = null, tries = 0;
    if (!list && !test) return;
    function quiet() {
      tries++;
      if (trying) { trying.stop(); trying = null; }
      if (test) { test.textContent = "들어 보기"; test.setAttribute("aria-pressed", "false"); hint.textContent = idle; }
    }
    function listen(id) {
      quiet();
      if (timers.some(function (t) { return t.done && !t.ack; })) return; // 진짜 알람이 울리는 중
      unlockAudio();
      var my = tries, len = list ? 5 : 15; // 설정에서는 들으면서 볼륨을 맞출 시간을 줌
      if (test) { test.textContent = "멈추기"; test.setAttribute("aria-pressed", "true"); }
      loadSound(id).then(function (b) {
        return audioCtx.resume().then(function () {
          if (my !== tries) return;
          trying = playSound(b, len);
          if (hint) hint.textContent = "작게 들리면 볼륨을 키우세요"; // 소리가 나는 동안에만
          setTimeout(function () { if (my === tries) quiet(); }, len * 1000);
        });
      }).catch(function () {
        if (my !== tries) return;
        quiet();
        $("#soundMsg").textContent = "소리를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.";
      });
      $("#soundMsg").textContent = "";
    }
    function show() {
      var id = soundId();
      if (name) name.textContent = SOUNDS.filter(function (s) { return s[0] === id; })[0][1];
      if (list) [].forEach.call(list.querySelectorAll("input"), function (i) { i.checked = i.value === id; });
    }
    if (list) SOUNDS.forEach(function (s) {
      var lab = el("label"), input = el("input");
      input.type = "radio"; input.name = "sound"; input.value = s[0]; input.autocomplete = "off";
      lab.appendChild(el("span", null, s[1])); lab.appendChild(input);
      // 이미 고른 소리도 다시 누르면 들려줌
      input.addEventListener("click", function () {
        try { localStorage.setItem(SOUND_KEY, s[0]); } catch (e) {}
        listen(s[0]);
      });
      list.appendChild(lab);
    });
    if (test) test.addEventListener("click", function () { if (test.getAttribute("aria-pressed") === "true") quiet(); else listen(soundId()); });
    window.addEventListener("pagehide", quiet);
    window.addEventListener("pageshow", show); // 소리를 고르고 뒤로 왔을 때
    window.addEventListener("storage", show);
    show();
    hushTry = quiet;
  })();
  // 개인정보처리방침과 설정의 "내 시간 기록 모두 지우기" (진행 중인 타이머는 그대로)
  (function () {
    var b = $("#mineClear"), msg = $("#mineClearMsg");
    if (!b) return;
    function has() { return mine.ask.length || Object.keys(mine.times).length; }
    redrawPicker = function () { b.disabled = !has(); msg.textContent = has() ? "" : "저장된 내 시간 기록이 없어요."; };
    b.hidden = false;
    b.addEventListener("click", function () {
      if (!confirm("모든 음식의 내 시간 기록을 지울까요? 되돌릴 수 없어요. 진행 중인 타이머는 그대로 있어요.")) return;
      mine = { ask: [], times: {} }; saveMine();
      redrawPicker(); tick();
      msg.textContent = "모두 지웠어요. 진행 중인 타이머는 그대로예요.";
    });
    readMine(); redrawPicker();
  })();
  if (timers.some(function (t) { return t.endAt; })) { unlockAudio(); loadSound(soundId()).catch(function () {}); } // 다른 페이지에서 켠 타이머도 울리게 미리 준비
  tick();
  // 뒤로 가기로 돌아왔을 때, 다른 페이지에서 바뀐 타이머를 다시 읽음
  window.addEventListener("pageshow", function (e) {
    if (!e.persisted) return;
    tick();
  });
  setInterval(tick, 250);
})();
