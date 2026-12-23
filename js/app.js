(function () {
  "use strict";

  var FOODS = window.FOODS || [];
  var STORAGE_KEY = "kitchen-timer:v1";
  var CUSTOM_ID = "custom";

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
  function beep() {
    if (!audioCtx || resuming) return;
    if (audioCtx.state === "running") { sound(); return; }
    var asked = Date.now();
    resuming = true;
    audioCtx.resume().then(function () {
      resuming = false;
      if (Date.now() - asked < 1500) sound();
    }, function () { resuming = false; });
  }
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
  try { timers = JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch (e) { timers = []; }
  function save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(timers)); } catch (e) {} }
  function remainingOf(t) { return t.endAt ? (t.endAt - Date.now()) / 1000 : t.remaining; }

  // ───────── tabs & options ─────────
  var tabNav = $("#tabNav");
  var panel = $("#panel");
  var activeId = null;

  function buildTabs() {
    if (!tabNav) return;
    FOODS.concat([{ id: CUSTOM_ID, emoji: "⏱️", name: "직접 설정" }]).forEach(function (f) {
      var b = el("button", "tab");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.dataset.id = f.id;
      b.innerHTML = '<span class="tab-emoji c-' + f.id + '" aria-hidden="true">' + f.emoji + "</span><span>" + f.name + "</span>";
      b.addEventListener("click", function () {
        if (window.SITE_ROOT) {
          location.href = window.SITE_ROOT + f.id + "/";
        } else {
          selectFood(f.id, true);
        }
      });
      tabNav.appendChild(b);
    });
  }

  function selectFood(id, updateHash) {
    if (!panel) return;
    if (id !== CUSTOM_ID && !findFood(id)) id = FOODS[0].id;
    activeId = id;
    var tabs = tabNav.querySelectorAll(".tab");
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].dataset.id === id;
      tabs[i].classList.toggle("active", on);
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
    }
    var cur = tabNav.querySelector(".tab.active");
    if (cur) tabNav.scrollLeft = cur.offsetLeft - 16;
    if (updateHash && history.replaceState) history.replaceState(null, "", "#" + id);
    if (id === CUSTOM_ID) renderCustom(); else renderFood(findFood(id));
  }

  function renderFood(food) {
    panel.innerHTML = "";
    panel.appendChild(el("h2", "panel-title", food.emoji + " " + food.title));

    var list = el("div", "choice-list");
    list.setAttribute("role", "radiogroup");
    food.options.forEach(function (o, i) {
      var lab = el("label", "choice");
      var input = el("input");
      input.type = "radio"; input.name = "opt"; input.value = i;
      input.autocomplete = "off"; if (i === 0) input.checked = true;
      var body = el("span", "choice-body");
      body.appendChild(el("span", "choice-label", o.label));
      body.appendChild(el("span", "choice-desc", o.desc || ""));
      lab.appendChild(input);
      lab.appendChild(body);
lab.appendChild(el("span", "choice-time", clock(o.seconds + (o.rest || 0))));
      list.appendChild(lab);
    });
    panel.appendChild(list);

    (food.modifiers || []).forEach(function (m) {
      var lab = el("label", "check");
      lab.dataset.modWrap = m.id;
      var input = el("input");
      input.type = "checkbox"; input.autocomplete = "off"; input.dataset.mod = m.id; input.checked = !!m.default;
      lab.appendChild(input);
      lab.appendChild(el("span", null, m.label + " (" + (m.seconds > 0 ? "+" : "−") + human(Math.abs(m.seconds)) + ")"));
      panel.appendChild(lab);
    });

    var summary = el("p", "summary");
    var restNote = el("p", "hint");
    restNote.textContent = "뜸이 필요한 요리예요. 조리가 끝나면 알림이 울리니 그때 불을 끄고 뚜껑을 덮어 두세요. 화면 꺼짐 방지가 켜진 채로 두면 알림이 제때 울립니다.";
    var btn = el("button", "start-btn");
    btn.type = "button";
    panel.appendChild(summary);
    if (food.hint) panel.appendChild(el("p", "hint", food.hint));
    panel.appendChild(restNote);
    panel.appendChild(btn);

    function skipped(opt, m) { return (opt.skip || []).indexOf(m.id) !== -1; }
    function compute() {
      var idx = +$("input[name=opt]:checked", panel).value;
      var opt = food.options[idx];
      var sec = opt.seconds, tags = [];
      (food.modifiers || []).forEach(function (m) {
        if (skipped(opt, m)) return;
        if ($('input[data-mod="' + m.id + '"]', panel).checked) { sec += m.seconds; tags.push(m.label.split(" (")[0]); }
      });
      return { sec: Math.max(5, sec), rest: opt.rest || 0, opt: opt, tags: tags };
    }
    function refresh() {
      var c = compute();
      (food.modifiers || []).forEach(function (m) {
        var w = $('label[data-mod-wrap="' + m.id + '"]', panel);
        if (w) w.style.display = skipped(c.opt, m) ? "none" : "";
      });
      summary.innerHTML = c.rest
        ? "조리 <strong>" + human(c.sec) + "</strong> + 뜸 <strong>" + human(c.rest) + "</strong> = 총 <strong>" + human(c.sec + c.rest) + "</strong>"
        : "총 조리 시간 <strong>" + human(c.sec) + "</strong>";
      restNote.hidden = !c.rest;
      btn.textContent = food.name + " 타이머 시작";
    }
    panel.onchange = refresh;
    refresh();

    btn.addEventListener("click", function () {
      var c = compute();
      addTimer(food.id, food.emoji + " " + food.name + " · " + c.opt.label, c.sec + c.rest, c.rest);
    });

    renderTips(food);
  }

  function renderCustom() {
    panel.innerHTML = "";
    panel.onchange = null;
    panel.appendChild(el("h2", "panel-title", "⏱️ 직접 시간 설정"));
    var row = el("div", "custom-row");
    row.innerHTML =
      '<label class="num"><input id="cMin" type="number" inputmode="numeric" min="0" max="180" value="5"><span>분</span></label>' +
      '<label class="num"><input id="cSec" type="number" inputmode="numeric" min="0" max="59" value="0"><span>초</span></label>';
    panel.appendChild(row);

    var presets = el("div", "presets");
    [60, 180, 300, 600, 900, 1800].forEach(function (s) {
      var p = el("button", "preset", human(s));
      p.type = "button";
      p.addEventListener("click", function () {
        $("#cMin").value = Math.floor(s / 60); $("#cSec").value = s % 60;
      });
      presets.appendChild(p);
    });
    panel.appendChild(presets);

    var name = el("input", "text-input");
    name.type = "text"; name.placeholder = "이름 (선택) · 예: 밥 뜸 들이기"; name.maxLength = 30;
    panel.appendChild(name);

    var btn = el("button", "start-btn", "타이머 시작");
    btn.type = "button";
    btn.addEventListener("click", function () {
      var mm = Math.min(180, Math.max(0, parseInt($("#cMin").value, 10) || 0));
var ss = Math.min(59, Math.max(0, parseInt($("#cSec").value, 10) || 0));
$("#cMin").value = mm; $("#cSec").value = ss;
var sec = mm * 60 + ss;
if (sec <= 0) { $("#cMin").focus(); return; }
      addTimer(CUSTOM_ID, "⏱️ " + (name.value.trim() || "내 타이머"), sec);
    });
    panel.appendChild(btn);
    renderTips(null);
  }

  function renderTips(food) {
    var box = $("#foodTips");
    if (!box) return;
    box.innerHTML = "";
    if (!food || !food.tips || !food.tips.length) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(el("h2", null, food.emoji + " " + food.name + " 요리 팁"));
    food.tips.forEach(function (t) {
      var d = el("details", "tip");
      var s = el("summary", null, "Q. " + t.q);
      var p = el("p"); p.innerHTML = t.a;
      d.appendChild(s); d.appendChild(p);
      box.appendChild(d);
    });
    box.querySelector("details").open = true;
  }

  // ───────── timers ─────────
  var listEl = $("#timerList");
  var emptyEl = $("#emptyNotice");
  var cards = {}; // id -> {root, time, bar, pauseBtn}
  var dock = null;  // 화면 아래 막대 (#timerList가 없는 페이지)

  function addTimer(food, title, sec, rest) {
    unlockAudio();
    askNotify();
    timers.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      food: food, title: title, total: sec,
      endAt: Date.now() + sec * 1000, remaining: sec, done: false, ack: false, rest: rest || 0, restDone: false
    });
    save();
    syncCards();
    tick();
    var sec2 = $("#timers");
    if (sec2 && sec2.getBoundingClientRect().top > window.innerHeight) sec2.scrollIntoView({ behavior: "smooth" });
  }

  function removeTimer(id) {
    timers = timers.filter(function (t) { return t.id !== id; });
    save(); syncCards(); tick();
  }

  function togglePause(t) {
    if (t.done) return;
    if (t.endAt) { t.remaining = remainingOf(t); t.endAt = null; }
    else { t.endAt = Date.now() + t.remaining * 1000; }
    save(); tick();
  }

  function addTime(t, s) {
    if (t.done) { t.done = false; t.ack = false; t.endAt = Date.now() + s * 1000; t.total = s; t.rest = 0; }
    else if (t.endAt) t.endAt += s * 1000;
    else t.remaining += s;
    t.total = Math.max(t.total, remainingOf(t));
    save(); tick();
  }

  function syncCards() {
    if (!listEl) return; // 막대(dock)를 쓰는 페이지
    var ids = {};
    timers.forEach(function (t) { ids[t.id] = true; });
    Object.keys(cards).forEach(function (id) {
      if (!ids[id]) { cards[id].root.remove(); delete cards[id]; }
    });
    timers.forEach(function (t, i) {
      if (!cards[t.id]) cards[t.id] = buildCard(t);
      var node = cards[t.id].root;
      if (listEl.children[i] !== node) listEl.insertBefore(node, listEl.children[i] || null);
    });
    emptyEl.hidden = timers.length > 0;
    $("#clearDone").hidden = !timers.some(function (t) { return t.done; });
    clearAll.hidden = timers.length === 0;
  }

  function buildCard(t) {
    var root = el("div", "timer");
    var bar = el("div", "timer-bar");
    var info = el("div", "timer-info");
    info.appendChild(el("div", "timer-title", t.title));
    var time = el("div", "timer-time");
    info.appendChild(time);
    var phase = el("div", "timer-phase");
    phase.hidden = true; info.appendChild(phase);
    var actions = el("div", "timer-actions");
    var plus = el("button", "icon-btn", "+30초");
    var pauseBtn = el("button", "icon-btn");
    var del = el("button", "icon-btn danger", "삭제");
    [plus, pauseBtn, del].forEach(function (b) { b.type = "button"; actions.appendChild(b); });
    plus.addEventListener("click", function () { addTime(t, 30); });
    pauseBtn.addEventListener("click", function () {
      if (t.done) { t.ack = true; save(); tick(); } else togglePause(t);
    });
    del.addEventListener("click", function () { removeTimer(t.id); });
    root.appendChild(bar); root.appendChild(info); root.appendChild(actions);
    return { root: root, time: time, bar: bar, pauseBtn: pauseBtn, phase: phase };
  }

  var lastBeep = 0;
  function tick() {
    var now = Date.now(), ringing = false, running = 0, soonest = null, changed = false, restRing = false;
    timers.forEach(function (t) {
      var c = cards[t.id];
      var rem = remainingOf(t);
       if (!t.done && t.rest > 0 && !t.restDone && t.endAt && rem <= t.rest) {
        t.restDone = true; changed = true;
        if (rem > 0 && t.rest - rem <= 30) { restRing = true; notifyRest(t); }
      }
      if (!t.done && rem <= 0) {
        t.done = true; t.endedAt = t.endAt; t.endAt = null; t.remaining = 0; t.doneAt = now; changed = true;
        notify(t);
      }
      if (t.done && !t.ack && now - (t.doneAt || now) > 60000) t.ack = true; // 1분 후 자동 멈춤
      if (t.done && !t.ack) ringing = true;
      if (!t.done && t.endAt) { running++; if (soonest === null || rem < soonest.rem) soonest = { rem: rem, t: t }; }
      if (!c) return;
      c.root.classList.toggle("done", t.done);
      c.root.classList.toggle("ringing", t.done && !t.ack);
      c.root.classList.toggle("paused", !t.done && !t.endAt);
      c.time.textContent = t.done ? "완료! 🎉" : clock(rem);
      if (t.rest > 0 && !t.done) {
        c.phase.hidden = false;
        c.phase.textContent = t.restDone
          ? "♨️ 뜸 들이는 중 · 불을 끄고 뚜껑을 덮어 두세요"
          : "조리 중 · 불 끄기까지 " + clock(rem - t.rest);
      } else {
        c.phase.hidden = true;
      }
      c.bar.style.transform = "scaleX(" + (t.done ? 1 : Math.min(1, 1 - rem / t.total)).toFixed(4) + ")";
      c.pauseBtn.textContent = t.done ? (t.ack ? "✓ 확인됨" : "알람 끄기") : (t.endAt ? "일시정지" : "계속");
      c.pauseBtn.disabled = t.done && t.ack;
    });
    if (changed) { save(); syncCards(); }
    if (restRing) {
      beep();
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    }
    if (ringing && now - lastBeep > 1500) {
      lastBeep = now; beep();
      if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
    }
        document.title = ringing ? "⏰ 완료! · 요리 타이머"
      : soonest ? clock(soonest.rem) + " · " + soonest.t.title.replace(/^\S+\s/, "")
      : BASE_TITLE;
    setWakeLock(running > 0 || ringing);
    if (dock) dock.update();
  }

  var clearDone = $("#clearDone") || el("button");
  clearDone.addEventListener("click", function () {
    timers = timers.filter(function (t) { return !t.done; });
    save(); syncCards(); tick();
  });

  var clearAll = el("button", clearDone.className, "전체 삭제");
  clearAll.type = "button";
  clearAll.hidden = true;
  if (clearDone.parentNode) clearDone.parentNode.insertBefore(clearAll, clearDone.nextSibling);
  clearAll.addEventListener("click", function () {
    if (!timers.length) return;
    if (!confirm("진행 중인 타이머를 포함해 모든 타이머를 삭제할까요?")) return;
    timers = [];
    save(); syncCards(); tick();
  });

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

  // ───────── 타이머 고르기 (허브와 음식 페이지, #work가 있을 때만) ─────────
  function plain(title) { return title.replace(/^\S+\s/, ""); } // 맨 앞 이모지 제거
  function button(cls, text, fn, key) {
    var b = el("button", cls, text);
    b.type = "button";
    if (key) b.dataset.key = key;
    b.addEventListener("click", fn);
    return b;
  }

  function buildPicker() {
    var work = $("#work"), nav = $("#chips"), tipBox = $("#foodTips"), page = window.START_FOOD;
    if (!work || !FOODS.length) return;
    var root = window.SITE_ROOT || "./";
    work.innerHTML =
      '<div class="dial"><svg viewBox="8 5 184 228" aria-hidden="true"><path d="M100 7C53 7 11 79 11 138a89 92 0 0 0 178 0C189 79 147 7 100 7Z"/></svg>' +
      '<div class="dial-text" aria-live="polite"><b id="dialTime"></b><small id="dialSub"></small></div></div>' +
      '<div><div class="opts" id="opts" role="group" aria-label="종류 선택"></div><div id="mods"></div>' +
      '<button type="button" class="go" id="go">타이머 시작</button><p class="work-hint" id="workHint"></p></div>';
    // 음식 페이지의 메뉴는 foods.js에서 자동으로 만듦 (허브는 HTML에 있음)
    if (page) FOODS.concat([{ id: CUSTOM_ID, name: "직접 설정" }]).forEach(function (f) {
      var a = el("a", null, f.name);
      a.href = root + f.id + "/"; a.dataset.food = f.id;
      nav.appendChild(a);
    });
    var chips = nav.querySelectorAll("a"), go = $("#go");
    var food, opt, on;
    var minIn, secIn, nameIn, presetBtns = []; // 직접 설정 페이지에서만 사용

    function skipped(m) { return (opt.skip || []).indexOf(m.id) !== -1; }
    function compute() {
      if (minIn) return { sec: num(minIn, 180) * 60 + num(secIn, 59), rest: 0 };
      var sec = opt.seconds;
      (food.modifiers || []).forEach(function (m) { if (on[m.id] && !skipped(m)) sec += m.seconds; });
      return { sec: Math.max(5, sec), rest: opt.rest || 0 };
    }
    function refresh() {
      var c = compute(), diff = c.sec - opt.seconds;
      $("#dialTime").textContent = clock(c.sec + c.rest).replace(/^0/, "");
      $("#dialSub").textContent = c.rest ? "조리 " + human(c.sec) + " + 뜸 " + human(c.rest)
        : diff ? human(opt.seconds) + (diff > 0 ? " + " : " − ") + human(Math.abs(diff))
        : food.title;
      $("#workHint").textContent = c.rest ? "불을 끌 때 한 번, 뜸까지 끝나면 다시 알려 드려요." : food.hint || "";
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
    function drawOptions(focus) {
      var opts = $("#opts"), mods = $("#mods");
      opts.textContent = ""; mods.textContent = "";
      food.options.forEach(function (o) {
        var b = button("", null, function () { opt = o; drawOptions(true); });
        var name = el("span", "opt-name", o.label);
        if (o === opt && o.desc) name.appendChild(el("small", null, o.desc));
        b.appendChild(name);
        b.appendChild(el("span", "opt-time", human(o.seconds + (o.rest || 0))));
        b.setAttribute("aria-pressed", o === opt ? "true" : "false");
        opts.appendChild(b);
        if (focus && o === opt) b.focus({ preventScroll: true });
      });
      (food.modifiers || []).forEach(function (m) {
        if (skipped(m)) return;
        var lab = el("label", "mod"), text = el("span", null, m.label), input = el("input");
        text.appendChild(el("small", null, (m.seconds > 0 ? "+" : "−") + human(Math.abs(m.seconds))));
        input.type = "checkbox"; input.autocomplete = "off"; input.checked = on[m.id];
        input.addEventListener("change", function () { on[m.id] = input.checked; refresh(); });
        lab.appendChild(text); lab.appendChild(input);
        mods.appendChild(lab);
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
    function pick(id) {
      var custom = page === CUSTOM_ID;
      food = custom ? { id: CUSTOM_ID } : findFood(id) || FOODS[0];
      if (!custom) {
        opt = food.options[0];
        on = {};
        (food.modifiers || []).forEach(function (m) { on[m.id] = !!m.default; });
      }
      for (var i = 0; i < chips.length; i++) {
        if (chips[i].dataset.food === food.id) {
          chips[i].setAttribute("aria-current", page ? "page" : "true");
          if (page) nav.scrollLeft = chips[i].offsetLeft - nav.offsetLeft - 60;
        } else chips[i].removeAttribute("aria-current");
      }
      if (custom) return drawCustom();
      drawOptions(); drawTips();
    }

    if (!page) nav.addEventListener("click", function (e) {
      var a = e.target.closest("a");
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; // 새 탭으로 열기는 그대로
      e.preventDefault();
      pick(a.dataset.food);
      if (history.replaceState) history.replaceState(null, "", "#" + food.id);
    });
    go.addEventListener("click", function () {
      var c = compute(), n = 1, title;
      var base = minIn ? "⏱️ " + (nameIn.value.trim() || "내 타이머") : food.emoji + " " + food.name + " · " + opt.label;
      if (c.sec <= 0) return minIn.focus();
      title = base;
      while (timers.some(function (t) { return t.title === title; })) title = base + " " + (++n);
      addTimer(food.id, title, c.sec + c.rest, c.rest);
      // 두 번 눌림 방지
      go.disabled = true; go.textContent = "시작했어요";
      if (dock) dock.root.inert = true;
      setTimeout(function () {
        go.disabled = false; go.textContent = "타이머 시작";
        if (dock) dock.root.inert = false;
      }, 900);
    });
    if (!page) window.addEventListener("hashchange", function () { pick(location.hash.slice(1)); });

    pick(page || location.hash.slice(1));
    // 허브의 "모두 보기"로 왔을 때: 팁은 방금 만들어졌으므로 직접 이동 (새로고침·뒤로 가기는 브라우저가 기억한 위치 유지)
    var nav0 = window.performance && performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    if (page && location.hash === "#foodTips" && !tipBox.hidden && (!nav0 || nav0.type === "navigate")) tipBox.scrollIntoView();
  }

  // ───────── 진행 중 타이머 막대 (#timerList가 없는 페이지) ─────────
  function buildDock() {
    var shade = el("div", "dock-shade"), root = el("section", "dock");
    var sheet = el("div", "dock-sheet"), bar = el("div", "dock-bar");
    root.id = "dock";
    root.setAttribute("aria-label", "진행 중인 타이머");
    sheet.id = "dockSheet";
    root.appendChild(sheet); root.appendChild(bar);
    document.body.appendChild(shade); document.body.appendChild(root);
    var opened = false, drawn = null, order = [];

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
      opened = v; draw();
      var f = v ? sheet.querySelector("button") : bar.querySelector("button");
      if (f) f.focus({ preventScroll: true });
    }
    function stopBtn(t) { return button("pill main", t.ack ? "확인" : "알람 끄기", function () { removeTimer(t.id); }, "main" + t.id); }
    function pauseBtn(t, cls) { return button(cls, t.endAt ? "일시정지" : "계속", function () { togglePause(t); }, "main" + t.id); }

    // 그려진 모양이 바뀌어야 할 때만 다시 그림 (숫자는 매번 갱신)
    function state() {
      return opened + "|" + !!wakeLock + "|" + order.map(function (t) {
        return t.id + (t.done ? (t.ack ? "a" : "d") : t.endAt ? "r" : "p") + (remainingOf(t) <= 30 ? "s" : "") + (t.restDone ? "h" : "");
      }).join();
    }
    function sort() { order = timers.slice().sort(function (a, b) { return rank(a) - rank(b); }); }

    function draw() {
      sort();
      if (!order.length) opened = false;
      drawn = state();
      var act = document.activeElement, key = act && root.contains(act) ? act.dataset.key : null;
      sheet.textContent = ""; bar.textContent = "";
      root.hidden = !order.length;
      shade.hidden = sheet.hidden = !opened;
      bar.hidden = opened;
      document.body.classList.toggle("has-dock", !!order.length);
      if (!order.length) { root.classList.remove("ringing"); return; }
      root.classList.toggle("ringing", !opened && order[0].done && !order[0].ack);
      if (opened) drawSheet(); else drawBar();
      if (!opened) document.body.style.setProperty("--dock", root.offsetHeight + "px");
      if (key) { var again = root.querySelector('[data-key="' + key + '"]'); if (again) again.focus({ preventScroll: true }); }
    }
    function drawBar() {
      var t = order[0], next = order[1];
      if (next) {
        var rest = button("dock-rest", null, function () { open(true); }, "rest"), ls = el("span", "dock-next");
        ls.appendChild(document.createTextNode(shortName(next) + " "));
        ls.appendChild(live(el("b"), next, timeText));
        if (order.length > 2) ls.appendChild(document.createTextNode(" 외 " + (order.length - 2) + "개"));
        rest.appendChild(ls); rest.appendChild(el("span", "dock-all", "모두 보기"));
        bar.appendChild(rest);
      }
      var main = button("dock-open" + (t.done || t.endAt ? "" : " paused") + (t.done ? " done" : t.restDone && t.rest ? " resting" : ""), null, function () { open(true); }, "open");
      main.setAttribute("aria-haspopup", "dialog");
      var name = el("span", "dock-name");
      name.appendChild(el("span", null, shortName(t)));
      name.appendChild(live(el("small"), t, function (t) { return phase(t, true) || (next ? "먼저 끝남" : "눌러서 조절"); }));
      main.appendChild(live(el("b", "dock-time"), t, timeText));
      main.appendChild(name);
      bar.appendChild(main);
      bar.appendChild(t.done ? stopBtn(t) : pauseBtn(t, "pill"));
      bar.appendChild(button("pill", "+30초", function () { addTime(t, 30); }, "plus" + t.id));
    }
    function drawSheet() {
      var head = el("div", "sheet-head"), title = el("strong", null, "타이머 " + order.length + "개");
      if (wakeLock) title.appendChild(el("small", null, "화면 꺼짐 방지 중"));
      head.appendChild(title);
      head.appendChild(button("sheet-close", "접기", function () { open(false); }, "close"));
      sheet.appendChild(head);
      order.forEach(function (t) {
        var item = el("div", "sheet-item" + (t.done ? " done" : !t.endAt ? " paused" : t.restDone && t.rest ? " resting" : ""));
        var top = el("div", "sheet-top"), name = el("span", "sheet-name", plain(t.title)), ctl = el("div", "sheet-ctl");
        name.appendChild(live(el("small"), t, function (t) { return phase(t); }));
        top.appendChild(live(el("b", "dock-time"), t, timeText));
        top.appendChild(name);
        top.appendChild(button("sheet-del", "삭제", function () { removeTimer(t.id); }, "del" + t.id));
        var minus = button("pill", "−30초", function () { addTime(t, -30); }, "minus" + t.id);
        minus.disabled = t.done || remainingOf(t) <= 30;
        ctl.appendChild(minus);
        ctl.appendChild(t.done ? stopBtn(t) : pauseBtn(t, "pill main"));
        ctl.appendChild(button("pill", "+30초", function () { addTime(t, 30); }, "plus" + t.id));
        item.appendChild(top); item.appendChild(ctl);
        sheet.appendChild(item);
      });
      if (order.length > 1) sheet.appendChild(button("sheet-clear", "모두 삭제", function () {
        if (!confirm("진행 중인 타이머를 포함해 모든 타이머를 삭제할까요?")) return;
        timers = []; save(); tick();
      }, "clear"));
    }

    shade.addEventListener("click", function () { open(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && opened) open(false); });
    return {
      root: root,
      update: function () {
        sort();
        if (state() !== drawn) { draw(); return; }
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
  buildTabs();
  if (panel) selectFood(window.START_FOOD || (location.hash || "").slice(1) || FOODS[0].id, false);
  window.addEventListener("hashchange", function () {
    if (!window.START_FOOD && panel) selectFood(location.hash.slice(1), false);
  });
  dock = listEl ? null : buildDock();
  buildPicker();
  syncCards();
  if (timers.some(function (t) { return t.endAt; })) unlockAudio(); // 다른 페이지에서 켠 타이머도 울리게 미리 준비
  tick();
  // 뒤로 가기로 돌아왔을 때, 다른 페이지에서 바뀐 타이머를 다시 읽음
  window.addEventListener("pageshow", function (e) {
    if (!e.persisted) return;
    try { timers = JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch (err) { return; }
    Object.keys(cards).forEach(function (id) { cards[id].root.remove(); });
    cards = {};
    syncCards(); tick();
  });
  setInterval(tick, 250);
})();
