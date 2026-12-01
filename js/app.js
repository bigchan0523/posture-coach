// 앱 화면: 홈 / 운동 / 기록 + 설정
import yaml from "./vendor/js-yaml.mjs";
import { runSession } from "./session.js";
import { store, sessionsByDay, streak, sessionStats, totals, exerciseHistory, exercisesWithHistory, dayKey, dayStats, monthStats } from "./store.js";
import { AREAS, areaOf, PRESETS, LEVELS, VIEW_TEXT, scaled, estimateMinutes, totalSets } from "./routines.js";
import { weekdayBars, trendLine, monthCalendar, rings, dayFractions, RING_COLORS } from "./charts.js";
import { sfx } from "./sound.js";
import { PICTOS } from "./pictos.js";
import { account } from "./account.js";
import { rig } from "./trackers.js";
import { trackersScreen, mountTrackers, unmountTrackers, onTrackerAct, trackerSummary, setTrackerExercises } from "./trackers-ui.js";

const defs = {};
let names = [];
const now0 = new Date();
const ui = { tab: "home", wTab: "presets", rTab: "overview", stack: [], formEx: null, testEx: "squat", confirmReset: false,
  weekOffset: 0, weekAnim: "", calY: now0.getFullYear(), calM: now0.getMonth(), calSel: dayKey(now0) };
const $view = document.getElementById("view");
const $sheet = document.getElementById("sheet");
const $video = document.getElementById("videoInput");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const exName = (ex) => defs[ex]?.display_name ?? ex;
const isHold = (ex) => defs[ex]?.type === "duration";
const amount = (it) => (it.sec ? `${it.sec}초` : `${it.reps}회`);
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

const ICON = {
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5 8 12l7 7"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  guide: '<svg viewBox="0 0 24 24"><path d="M5 4h10l4 4v12H5z"/><path d="M9 12h6M9 16h4"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  flame: '<svg viewBox="0 0 24 24"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.4 1.3-3.8 2.3-4.8.3 1.6 1.2 2.6 2.2 2.8C11 8.5 11 5.5 12 3z"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  film: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M10 9.5v5l4-2.5z"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.6 4-5.3 7.5-5.3s6.3 1.7 7.5 5.3"/></svg>',
  tracker: '<svg viewBox="0 0 24 24"><rect x="6" y="8" width="12" height="12" rx="3.5"/><path d="M9 4.8a5 5 0 0 1 6 0M10.6 2.8"/><circle cx="12" cy="14" r="1.6"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>',
};

// 운동 표시: 동작 픽토그램 + 부위 색 (tools/make-pictos.mjs 로 생성)
const mark = (ex) => `<span class="mark a-${areaOf(ex)}" aria-hidden="true">${PICTOS[ex] || ""}</span>`;

// ---------- 데이터 ----------
async function loadDefs() {
  names = await (await fetch("exercises/manifest.json")).json();
  await Promise.all(names.map(async (n) => { defs[n] = yaml.load(await (await fetch(`exercises/${n}.yaml`)).text()); }));
  setTrackerExercises(defs);
}

function routineById(id) {
  return PRESETS.find((p) => p.id === id) || store.custom.find((c) => c.id === id) || null;
}
function todayRoutine() {
  const r = routineById(store.today.routine) || PRESETS[0];
  return scaled(r, r.custom ? "easy" : store.today.level);
}

// ---------- 화면 그리기 ----------
function render() {
  document.querySelectorAll(".tabbar button").forEach((b) => b.setAttribute("aria-current", b.dataset.tab === ui.tab ? "page" : "false"));
  const top = ui.stack[ui.stack.length - 1];
  let html;
  unmountTrackers();
  if (top) html = { routine: routineScreen, exercise: exerciseScreen, editor: editorScreen, record: recordScreen, trackers: () => trackersScreen(backBar) }[top.type](top);
  else html = { home: homeScreen, workouts: workoutsScreen, records: recordsScreen }[ui.tab]();
  $view.innerHTML = html;
  $view.scrollTop = 0;
  if (top?.type === "trackers") mountTrackers();
}

function push(screen) { ui.stack.push(screen); render(); window.scrollTo(0, 0); }
function pop() { ui.stack.pop(); render(); }

const backBar = (title, right = "") => `<header class="bar"><button class="icon-btn" data-act="back" aria-label="뒤로">${ICON.back}</button><h1>${esc(title)}</h1><div class="bar-right">${right}</div></header>`;
const segmented = (key, items, current) => `<div class="seg" role="tablist">${items.map(([id, label]) => `<button role="tab" aria-selected="${id === current}" data-act="seg" data-key="${key}" data-val="${id}">${label}</button>`).join("")}</div>`;

// ----- 홈 -----
function homeScreen() {
  const now = new Date();
  const days = sessionsByDay();
  const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7) + ui.weekOffset * 7);
  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return d; });
  const st = streak();
  const r = todayRoutine();
  const lv = LEVELS.find((l) => l.id === r.level);
  const last = store.history[store.history.length - 1];
  const anim = ui.weekAnim;
  ui.weekAnim = "";

  return `
  <header class="home-head">
    <img class="brand-logo" src="img/logo.svg" alt="자코자코">
    <div class="hello"><span>${now.getMonth() + 1}월 ${now.getDate()}일 ${WEEK[now.getDay()]}요일${helloName()}</span><h1>${greeting()}</h1></div>
    <div class="bar-right">
      ${streakChip(st)}
      <button class="icon-btn" data-act="settings" aria-label="설정">${ICON.gear}</button>
    </div>
  </header>
  ${ui.weekOffset === 0 ? "" : `<div class="date-row"><p class="date">${week[0].getMonth() + 1}월 ${week[0].getDate()}일 ~ ${week[6].getMonth() + 1}월 ${week[6].getDate()}일</p><button class="text-btn" data-act="week-today">이번 주</button></div>`}
  <div class="week-wrap" id="weekSwipe" aria-label="좌우로 밀어서 다른 주 보기"><div class="week ${anim}">${week.map((d) => {
    const done = days.has(dayKey(d));
    const today = dayKey(d) === dayKey(now);
    const future = d > now;
    return `<button class="day${today ? " today" : ""}${done ? " done" : ""}${future ? " future" : ""}" data-act="open-day" data-day="${dayKey(d)}" ${future ? "disabled" : ""}><span>${WEEK[d.getDay()]}</span><b>${d.getDate()}</b><i></i></button>`;
  }).join("")}</div></div>

  <section class="hero">
    <p class="hero-k">오늘의 루틴</p>
    <h2>${esc(r.name)}${lv ? ` <span class="lv lv-${lv.id}">${lv.name}</span>` : ""}</h2>
    <p class="hero-meta">${r.items.length}가지 운동, ${totalSets(r)}세트, 약 ${estimateMinutes(r, store.settings.restSec)}분</p>
    <ol class="hero-list">${r.items.map((it) => `<li>${esc(exName(it.ex))} <span>${it.sets}×${amount(it)}</span></li>`).join("")}</ol>
    <div class="hero-actions">
      <button class="btn white" data-act="start-today">운동 시작</button>
      <button class="btn clear" data-act="change-today">루틴 바꾸기</button>
    </div>
  </section>

  <div class="home-side">
  <section class="block">
    <h3>자세 테스트</h3>
    <p class="muted">한 세트만 해보고 자세 점수를 받아요</p>
    <div class="row-inline">
      <button class="picker" data-act="pick-ex" data-for="test" aria-label="테스트할 운동 고르기">${mark(ui.testEx)}<span>${esc(exName(ui.testEx))}</span>${ICON.down}</button>
      <button class="btn primary" data-act="start-test">테스트</button>
    </div>
  </section>

  <section class="block">
    <h3>최근 운동</h3>
    ${last ? recordRow(last) : `<p class="empty">아직 기록이 없어요. 오늘의 루틴으로 첫 운동을 시작해보세요.</p>`}
  </section>
  </div>`;
}

// 인사: 닉네임(설정) → 구글 이름 → 없으면 인사만
//  상황(오늘 운동 함 / 기록 끊김 / 연속 7일+)과 시간대에 따라 문구를 골라, 앱을 켤 때마다 바뀜
// 한 줄에 다 보이게 짧게 (이름 포함 16자 안팎)
const GREETS = {
  done: ["오늘 운동 완료!", "오늘도 해냈어요", "오늘도 수고했어요"],
  ash: ["다시 불 붙여볼까요?", "오늘부터 다시 1일!", "다시 가볍게 시작!"],
  hot: ["벌써 연속 {n}일째!", "불꽃이 꺼지지 않게!", "연속 {n}일 이어가요"],
  morning: ["좋은 아침이에요", "몸 풀고 시작해요", "아침 운동 어때요?"],
  day: ["오늘도 가볍게!", "스트레칭 어때요?", "10분이면 충분해요"],
  evening: ["오늘도 고생했어요", "마무리 운동 한 판?", "가볍게 몸 풀어요"],
  night: ["5분이면 충분해요", "자기 전 스트레칭!", "자기 전 한 세트?"],
};
const greetSeed = Math.random();
function greeting() {
  const n = streak();
  const doneToday = store.history.some((h) => dayKey(h.ts) === dayKey(new Date()));
  const hr = new Date().getHours();
  const key = doneToday ? "done" : n === 0 && store.history.length ? "ash" : n >= 7 ? "hot"
    : hr >= 5 && hr < 11 ? "morning" : hr < 17 && hr >= 11 ? "day" : hr >= 17 && hr < 22 ? "evening" : "night";
  const list = GREETS[key];
  return list[Math.floor(greetSeed * list.length)].replace("{n}", n);
}
// 닉네임은 날짜 줄에 (인사 문구가 한 줄에 다 보이게)
const helloName = () => { const n = (store.settings.nickname || account.user?.displayName || "").trim(); return n ? ` · ${esc(n)}님` : ""; };

// 연속 기록 불꽃: 기록이 쌓일수록 불꽃반응 색으로 등급이 올라감
// (리튬 빨강 → 칼슘 주황 → 나트륨 노랑 → 바륨 초록 → 구리 청록 → 칼륨 보라 → 스트론튬 분홍)
const FLAME_TIERS = [
  [100, "#ff2d9a", "#ffa3d6", "#e0207f"], [60, "#a64dff", "#e0a8ff", "#9035ef"], [30, "#10bfae", "#7ff0e0", "#0a9e90"],
  [14, "#2fcf4a", "#a8f08a", "#1fae37"], [7, "#ffc800", "#fff07a", "#c99a00"], [3, "#ff8a00", "#ffc06b", "#f07800"], [1, "#ff3b30", "#ff8a65", "#ff3b30"],
];
// 연속 기록이 끊긴 날(기록은 있는데 0일): 잿더미 + 꺼져가는 불씨
const ASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.2 9.2c-1-1.3-.5-2.8.6-3.6-.1 1.1.6 1.7 1.3 2" fill="none" stroke="#bdb6b0" stroke-width="1.3" stroke-linecap="round" opacity=".85"/><path d="M14.8 8.4c.8-1 .4-2.2-.4-2.8" fill="none" stroke="#cbc5c0" stroke-width="1.2" stroke-linecap="round" opacity=".6"/><path d="M6.2 16.2 15.6 11" stroke="#4a3f39" stroke-width="2" stroke-linecap="round"/><path d="M8.6 11.4l9.2 5.2" stroke="#5a4c44" stroke-width="2" stroke-linecap="round"/><path d="M2.8 20.2c.4-1.9 1.6-2.9 2.9-3.1.4-1.9 2-3.2 3.8-3 .8-1.4 2.2-2.1 3.6-1.8 1.5.3 2.4 1.4 2.6 2.7 1.7-.2 3.3.9 3.8 2.6 1.1.3 1.8 1.2 1.9 2.6z" fill="#8f8781"/><path d="M6 19.2c.6-1.3 1.8-2 3-1.9.6-1.1 1.7-1.6 2.9-1.4 1.2.2 2 1 2.2 2 1.2 0 2.3.6 2.8 1.6z" fill="#a8a09a"/><circle cx="9.4" cy="18.6" r=".95" fill="#ff6a2b"/><circle cx="14.6" cy="17.9" r=".75" fill="#ffa24d"/><circle cx="12.2" cy="19.4" r=".55" fill="#ff7a3a" opacity=".85"/><circle cx="16.8" cy="19.6" r=".45" fill="#ff8a3d" opacity=".7"/></svg>';
function streakChip(n) {
  if (n === 0 && store.history.length) return `<button class="streak" style="color:#6f6a66;background:#8a817a1f" data-act="open-calendar" aria-label="연속 기록이 끊겼어요, 달력 보기">${ASH}0일</button>`;
  const t = FLAME_TIERS.find(([min]) => n >= min);
  const [c1, c2, text] = t ? t.slice(1) : ["#b8c4cf", "#d5dde4", "#8a9aaa"];
  const glow = n >= 14;
  const id = `fl${n}`;
  const svg = `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c1}"/></linearGradient></defs>${glow ? `<ellipse cx="12" cy="15" rx="8" ry="8" fill="${c1}" opacity=".18"/>` : ""}<path d="M12 2.5c1.2 3.6 5.6 6 5.6 11.2A5.6 5.6 0 0 1 6.4 13.7c0-2.7 1.4-4.3 2.6-5.4.3 1.8 1.3 2.9 2.4 3.1C11 8 10.9 5.1 12 2.5z" fill="url(#${id})"/><path d="M12 11.5c.6 1.6 2.4 2.6 2.4 4.6a2.4 2.4 0 0 1-4.8 0c0-1.2.7-2 1.3-2.5.1.8.5 1.2 1 1.3-.2-1.3-.3-2.4.1-3.4z" fill="#fff" opacity=".55"/></svg>`;
  return `<button class="streak" style="color:${text};background:${c1}1f" data-act="open-calendar" aria-label="연속 ${n}일, 달력 보기">${svg}${n}일</button>`;
}

function recordRow(h) {
  const st = sessionStats(h);
  const d = new Date(h.ts);
  const when = `${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours() < 12 ? "오전" : "오후"} ${((d.getHours() + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, "0")}`;
  const parts = [`${h.items.length}가지`];
  if (st.reps) parts.push(`${st.reps}회`);
  return `<button class="row" data-act="open-record" data-id="${h.id}">
    <div class="row-main"><b>${esc(h.title)}</b><span class="muted">${when}, ${parts.join(", ")}</span></div>
    ${st.avgScore != null ? `<span class="score g-${grade(st.avgScore)}">${st.avgScore}점</span>` : ""}${ICON.chev}</button>`;
}
const grade = (s) => (s >= 90 ? "A" : s >= 80 ? "B" : s >= 70 ? "C" : s >= 60 ? "D" : "F");

// ----- 운동 탭 -----
function workoutsScreen() {
  let body = "";
  if (ui.wTab === "presets") {
    body = `<p class="muted pad">루틴을 골라 오늘의 루틴으로 정하거나 바로 시작하세요</p>` + PRESETS.map((p) => routineRow(p)).join("");
  } else if (ui.wTab === "all") {
    body = AREAS.map((a) => `<h3 class="group">${a.name}</h3>${a.exercises.map((ex) => `
      <button class="row" data-act="open-exercise" data-ex="${ex}">${mark(ex)}
        <div class="row-main"><b>${esc(exName(ex))}</b><span class="muted">${VIEW_TEXT[defs[ex].view]}${isHold(ex) ? ", 시간 유지" : ""}</span></div>${ICON.chev}</button>`).join("")}`).join("");
  } else {
    body = store.custom.map((c) => routineRow(c)).join("")
      + (store.custom.length ? "" : `<p class="empty">직접 만든 루틴이 없어요. 하고 싶은 운동을 골라 나만의 루틴을 만들어보세요.</p>`)
      + `<button class="btn outline wide" data-act="new-routine">${ICON.plus}새 루틴 만들기</button>`;
  }
  return `<header class="bar"><h1>운동</h1></header>
    ${segmented("wTab", [["presets", "추천 루틴"], ["all", "전체 운동"], ["mine", "내 루틴"]], ui.wTab)}
    <div class="list">${body}</div>`;
}

function routineRow(base) {
  const isToday = store.today.routine === base.id;
  const r = scaled(base, isToday ? store.today.level : "easy");
  return `<button class="row routine" data-act="open-routine" data-id="${r.id}">
    <span class="r-stack">${r.items.slice(0, 3).map((it) => mark(it.ex)).join("")}</span>
    <div class="row-main"><b>${esc(r.name)}${isToday ? ' <span class="tag">오늘</span>' : ""}</b>
    <span class="muted">${esc(r.note || `${r.items.length}가지 운동`)}, 약 ${estimateMinutes(r, store.settings.restSec)}분</span></div>${ICON.chev}</button>`;
}

function routineScreen({ id, level }) {
  const base = routineById(id);
  if (!base) { ui.stack.pop(); return workoutsScreen(); }
  const r = scaled(base, base.custom ? "easy" : level);
  const right = base.custom ? `<button class="text-btn" data-act="edit-routine" data-id="${id}">수정</button>` : "";
  return `${backBar(base.name, right)}
    ${base.custom ? "" : `<div class="levels">${segmented("level", LEVELS.map((l) => [l.id, l.name]), r.level)}</div>`}
    <p class="muted pad">${r.items.length}가지 운동, ${totalSets(r)}세트, 약 ${estimateMinutes(r, store.settings.restSec)}분</p>
    <div class="list">${r.items.map((it) => `
      <div class="row static">${mark(it.ex)}<div class="row-main"><b>${esc(exName(it.ex))}</b><span class="muted">${it.sets}세트 × ${amount(it)}, ${VIEW_TEXT[defs[it.ex].view]}</span></div></div>`).join("")}</div>
    <div class="actions-bottom">
      <button class="btn outline" data-act="set-today" data-id="${id}">${store.today.routine === id && (base.custom || store.today.level === r.level) ? "오늘의 루틴이에요" : "오늘의 루틴으로"}</button>
      <button class="btn primary" data-act="start-routine" data-id="${id}">바로 시작</button>
    </div>`;
}

function exerciseScreen({ ex }) {
  const d = defs[ex];
  const muscles = (d.target_muscles || []).join(", ");
  return `${backBar(d.display_name)}
    <div class="ex-head">${mark(ex)}<div><p class="ex-view">${VIEW_TEXT[d.view]}</p><p class="muted">${esc(d.description || "")}</p>${muscles ? `<p class="muted small">주로 쓰는 근육: ${esc(muscles)}</p>` : ""}</div></div>
    <div class="list">
      <button class="row" data-act="ex-test" data-ex="${ex}"><span class="mark plain">${ICON.flame}</span><div class="row-main"><b>자세 테스트</b><span class="muted">${isHold(ex) ? "30초" : "10회"} 한 세트 후 점수</span></div>${ICON.chev}</button>
      <button class="row" data-act="ex-free" data-ex="${ex}"><span class="mark plain">${ICON.camera}</span><div class="row-main"><b>자유롭게 하기</b><span class="muted">목표 없이 카메라로 세면서</span></div>${ICON.chev}</button>
      <button class="row" data-act="ex-video" data-ex="${ex}"><span class="mark plain">${ICON.film}</span><div class="row-main"><b>촬영한 영상 분석</b><span class="muted">갤러리 영상이나 새로 찍은 영상</span></div>${ICON.chev}</button>
    </div>`;
}

function editorScreen(s) {
  const r = s.draft;
  return `${backBar(s.isNew ? "새 루틴" : "루틴 수정", s.isNew ? "" : `<button class="icon-btn danger" data-act="delete-routine" aria-label="루틴 삭제">${ICON.trash}</button>`)}
    <label class="field pad"><span>루틴 이름</span><input id="rName" value="${esc(r.name)}" placeholder="예: 아침 하체" maxlength="20"></label>
    <div class="list">${r.items.map((it, i) => `
      <div class="edit-row" data-i="${i}">
        <button class="picker" data-act="pick-ex" data-for="editor" data-i="${i}" data-ex="${it.ex}" aria-label="운동 고르기">${mark(it.ex)}<span>${esc(exName(it.ex))}</span>${ICON.down}</button>
        <label class="num"><input type="number" inputmode="numeric" min="1" max="10" value="${it.sets}" data-act="ed-sets" data-i="${i}" aria-label="세트">세트</label>
        <label class="num"><input type="number" inputmode="numeric" min="1" max="300" value="${it.sec ?? it.reps}" data-act="ed-amt" data-i="${i}" aria-label="${isHold(it.ex) ? "초" : "횟수"}">${isHold(it.ex) ? "초" : "회"}</label>
        <button class="icon-btn" data-act="ed-del" data-i="${i}" aria-label="빼기">${ICON.trash}</button>
      </div>`).join("")}</div>
    <button class="btn outline wide" data-act="ed-add">${ICON.plus}운동 추가</button>
    ${s.error ? `<p class="error pad">${esc(s.error)}</p>` : ""}
    <div class="actions-bottom"><button class="btn primary wide" data-act="ed-save">저장</button></div>`;
}

// ----- 기록 탭 -----
function recordsScreen() {
  const hist = store.history;
  let body = "";
  if (!hist.length && ui.rTab !== "overview") {
    body = `<p class="empty">운동을 하면 여기에 기록이 쌓여요. 운동한 날, 자주 운동하는 요일, 자세 점수 변화를 볼 수 있어요.</p>`;
  } else if (ui.rTab === "overview") {
    const t = totals();
    body = `<div class="stats">
        <div><b>${t.sessions}</b><span>운동 횟수</span></div>
        <div><b>${t.reps}</b><span>총 반복</span></div>
        <div><b>${t.avgScore ?? "-"}</b><span>평균 점수</span></div>
        <div><b>${streak()}일</b><span>연속</span></div>
      </div>
      ${calendarBlock()}
      ${hist.length ? `<section class="block chart"><h3>자주 운동하는 요일</h3>${weekdayBars(hist)}<p class="tip" aria-live="polite"></p></section>` : ""}`;
  } else if (ui.rTab === "form") {
    const exs = exercisesWithHistory();
    if (!exs.length) body = `<p class="empty">아직 점수가 매겨진 동작이 없어요.</p>`;
    else {
      if (!exs.includes(ui.formEx)) ui.formEx = exs[0];
      const { points, faults } = exerciseHistory(ui.formEx);
      const maxF = faults[0]?.[1] || 1;
      body = `<div class="chips">${exs.map((e) => `<button class="chip" aria-pressed="${e === ui.formEx}" data-act="form-ex" data-ex="${e}">${esc(exName(e))}</button>`).join("")}</div>
        <section class="block chart"><h3>${esc(exName(ui.formEx))} 자세 점수</h3><p class="muted">운동한 날마다 평균</p>${trendLine(points)}<p class="tip" aria-live="polite"></p></section>
        <section class="block"><h3>자주 나온 지적</h3>${faults.length ? `<ul class="faults">${faults.slice(0, 6).map(([m, n]) => `<li><span>${esc(m)}</span><i style="width:${Math.round((n / maxF) * 100)}%"></i><b>${n}번</b></li>`).join("")}</ul>` : `<p class="muted">지적받은 적이 없어요</p>`}</section>`;
    }
  } else {
    const groups = new Map();
    for (const h of [...hist].reverse()) {
      const k = dayKey(h.ts);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(h);
    }
    body = [...groups.entries()].map(([k, hs]) => {
      const d = new Date(hs[0].ts);
      return `<h3 class="group">${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일</h3>${hs.map(recordRow).join("")}`;
    }).join("");
  }
  return `<header class="bar"><h1>기록</h1></header>
    ${segmented("rTab", [["overview", "한눈에"], ["form", "자세"], ["list", "전체 기록"]], ui.rTab)}
    <div class="list">${body}</div>`;
}

function calendarBlock() {
  const goals = store.settings;
  const ms = monthStats(ui.calY, ui.calM);
  const now = new Date();
  const isNow = ui.calY === now.getFullYear() && ui.calM === now.getMonth();
  const sel = dayStats(ui.calSel);
  const sd = new Date(ui.calSel + "T00:00:00");
  const legend = [
    ["운동 시간", sel.minutes, `/ ${goals.goalMin}분`],
    ["반복 횟수", sel.reps, `/ ${goals.goalReps}회`],
    ["자세 점수", sel.avgScore ?? "-", "/ 100점"],
  ];
  return `<section class="block cal">
    <div class="cal-top">
      <button class="icon-btn" data-act="cal-prev" aria-label="이전 달">${ICON.back}</button>
      <h3>${ui.calY !== now.getFullYear() ? `${ui.calY}년 ` : ""}${ui.calM + 1}월</h3>
      <button class="icon-btn" data-act="cal-next" aria-label="다음 달" ${isNow ? "disabled" : ""}>${ICON.chev}</button>
    </div>
    <p class="cal-sum">운동한 날 <b>${ms.days}일</b><span class="sep"></span><b>${ms.reps}</b>회<span class="sep"></span><b>${ms.minutes}</b>분</p>
    ${monthCalendar(ui.calY, ui.calM, ui.calSel, dayStats, goals)}
    <div class="cal-detail">
      <h4>${sd.getMonth() + 1}월 ${sd.getDate()}일 ${WEEK[sd.getDay()]}요일</h4>
      <div class="cal-detail-body">
        ${rings(dayFractions(sel, goals), 112)}
        <ul class="ring-legend">${legend.map(([label, v, goal], i) => `<li><i style="background:${RING_COLORS[i]}"></i><div><span>${label}</span><b>${v}</b><small>${goal}</small></div></li>`).join("")}</ul>
      </div>
      ${sel.list.length ? `<div class="list">${sel.list.map(recordRow).join("")}</div>` : `<p class="muted">이날은 운동 기록이 없어요</p>`}
    </div>
  </section>`;
}

/** 운동 고르기 창 (흰 바탕, 파란 글자, 스크롤) */
function pickExercise(current, onPick) {
  pickCb = onPick;
  $sheet.querySelector(".sheet").dataset.kind = "pick";
  $sheet.querySelector(".sheet").innerHTML = `
    <div class="sheet-head"><h2>운동 고르기</h2><button class="text-btn" data-act="close-sheet">닫기</button></div>
    <div class="pick-list">${AREAS.map((a) => `<h3 class="group">${a.name}</h3>${a.exercises.map((ex) => `
      <button class="pick${ex === current ? " on" : ""}" data-pick="${ex}">${mark(ex)}<span>${esc(exName(ex))}</span><small>${VIEW_TEXT[defs[ex].view]}</small>${ex === current ? ICON.check : ""}</button>`).join("")}`).join("")}</div>`;
  $sheet.hidden = false;
  $sheet.querySelector(".sheet").classList.add("tall");
  $sheet.querySelector(".pick.on")?.scrollIntoView({ block: "center" });
}
let pickCb = null;

function recordScreen({ id }) {
  const h = store.history.find((x) => x.id === id);
  if (!h) { ui.stack.pop(); return recordsScreen(); }
  const st = sessionStats(h);
  const d = new Date(h.ts);
  return `${backBar(h.title, `<button class="icon-btn danger" data-act="delete-record" data-id="${id}" aria-label="기록 삭제">${ICON.trash}</button>`)}
    <p class="muted pad">${d.getMonth() + 1}월 ${d.getDate()}일, ${Math.max(1, Math.round(h.durationSec / 60))}분${st.avgScore != null ? `, 평균 ${st.avgScore}점` : ""}</p>
    <div class="list">${h.items.map((it) => `
      <section class="block">
        <h3>${esc(it.name)}</h3>
        <ol class="sets">${it.sets.map((s) => {
          const avg = s.scores?.length ? Math.round(s.scores.reduce((a, b) => a + b, 0) / s.scores.length) : null;
          const amt = s.sec ? `${Math.floor(s.sec)}초${s.targetSec ? ` / ${s.targetSec}초` : ""}` : `${s.reps}회${s.target ? ` / ${s.target}회` : ""}`;
          const f = Object.entries(s.faults || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}번`).join(", ");
          return `<li><span>${amt}${s.skipped ? " (중간에 넘김)" : ""}</span>${avg != null ? `<b class="g-${grade(avg)}">${avg}점</b>` : ""}${f ? `<small>${esc(f)}</small>` : ""}</li>`;
        }).join("")}</ol>
      </section>`).join("")}</div>`;
}

// ----- 설정 -----
function openSettings() {
  const s = store.settings;
  const seg = (key, items) => `<div class="seg small">${items.map(([v, l]) => `<button aria-selected="${s[key] === v}" data-set="${key}" data-val="${v}">${l}</button>`).join("")}</div>`;
  const toggle = (key, label) => `<label class="switch"><span>${label}</span><input type="checkbox" data-set="${key}" ${s[key] ? "checked" : ""}></label>`;
  $sheet.querySelector(".sheet").classList.remove("tall");
  $sheet.querySelector(".sheet").dataset.kind = "settings";
  $sheet.querySelector(".sheet").innerHTML = `
    <div class="sheet-head"><h2>설정</h2><button class="text-btn" data-act="close-sheet">닫기</button></div>
    ${accountBlock()}
    <button class="row" data-act="open-trackers"><span class="mark plain">${ICON.tracker}</span><div class="row-main"><b>측정 방법 · 모션 트래커</b><span class="muted">${esc(trackerSummary().src)}</span></div>${ICON.chev}</button>
    <div class="field"><span>카메라</span>${seg("facing", [["user", "앞쪽 (화면 보며)"], ["environment", "뒤쪽 (남이 찍기)"]])}</div>
    <div class="field"><span>인식 정확도</span>${seg("model", [["lite", "빠르게"], ["full", "정확하게"]])}</div>
    <div class="field"><span>세트 사이 휴식</span>${seg("restSec", [[15, "15초"], [30, "30초"], [45, "45초"], [60, "60초"], [90, "90초"]])}</div>
    <div class="field"><span>하루 목표 운동 시간 (달력 바깥 링)</span>${seg("goalMin", [[10, "10분"], [20, "20분"], [30, "30분"], [45, "45분"], [60, "60분"]])}</div>
    <div class="field"><span>하루 목표 반복 횟수 (달력 가운데 링)</span>${seg("goalReps", [[50, "50회"], [100, "100회"], [150, "150회"], [200, "200회"]])}</div>
    ${toggle("voice", "음성 안내")}
    ${toggle("sounds", "효과음")}
    ${toggle("debug", "운동 중 각도 표시 (확인용)")}
    <button class="row" data-act="guide-again"><span class="mark plain">${ICON.guide}</span><div class="row-main"><b>초반 가이드 다시 하기</b><span class="muted">운동 경험·집중 부위로 루틴 다시 고르기</span></div>${ICON.chev}</button>
    <button class="btn outline danger wide" data-act="reset-data">${ui.confirmReset ? "한 번 더 누르면 모든 기록이 지워져요" : "기록 모두 지우기"}</button>
    <p class="muted small">${account.user ? "기록은 이 폰과 구글 계정에 저장돼요. 지우면 계정에서도 지워져요." : "기록은 이 폰에만 저장돼요. 로그인하면 계정에도 저장돼요."}</p>`;
  $sheet.hidden = false;
}

// ----- 계정 -----
// 닉네임 줄 (로그인 안 해도 바꿀 수 있음)
const nickRow = () => `<button class="nick-row" data-act="edit-nick"><span><small>닉네임</small><b>${esc(store.settings.nickname || account.user?.displayName || "정하지 않음")}</b></span><em>바꾸기</em></button>`;
function accountBlock() {
  const a = account, u = a.user;
  const err = a.error ? `<p class="error">${esc(a.error)}</p>` : "";
  if (!a.ready) return `<div class="acct"><p class="muted">계정 확인 중…</p></div>`;
  if (!a.available) return `<div class="acct"><div class="acct-row">${ICON.user}<div><b>구글 계정</b><span class="muted small">로그인 준비 중이에요 (Firebase 설정 파일을 넣고 빌드하면 켜져요)</span></div></div>${nickRow()}</div>`;
  if (!u) return `<div class="acct"><div class="acct-row">${ICON.user}<div><b>구글 계정으로 로그인</b><span class="muted small">기록이 계정에 저장돼서 앱을 다시 깔거나 폰을 바꿔도 남아요</span></div></div>
    ${nickRow()}<button class="btn primary wide" data-act="acct-in" ${a.status === "signing" ? "disabled" : ""}>${a.status === "signing" ? "로그인 중…" : "구글로 로그인"}</button>${err}</div>`;
  return `<div class="acct"><div class="acct-row">${u.photoUrl ? `<img src="${esc(u.photoUrl)}" alt="" referrerpolicy="no-referrer">` : ICON.user}<div><b>${esc(u.displayName || "내 계정")}</b><span class="muted small">${esc(u.email)}</span></div></div>
    ${nickRow()}
    <button class="btn outline wide" data-act="acct-out">로그아웃</button>${err}</div>`;
}

// ----- 닉네임 -----
const NICK_MAX = 10;
function openNickname() {
  const sh = $sheet.querySelector(".sheet");
  sh.dataset.kind = "nick";
  sh.classList.remove("tall");
  const cur = store.settings.nickname || account.user?.displayName || "";
  sh.innerHTML = `
    <div class="sheet-head"><h2>닉네임 바꾸기</h2><button class="text-btn" data-act="close-sheet">닫기</button></div>
    <label class="nick-input"><input id="nickIn" maxlength="${NICK_MAX}" value="${esc(cur.slice(0, NICK_MAX))}" placeholder="예: 현준" autocomplete="off"><span id="nickCnt">${Math.min(cur.length, NICK_MAX)}/${NICK_MAX}</span></label>
    <button class="btn primary wide" data-act="save-nick">저장</button>`;
  $sheet.hidden = false;
  const inp = document.getElementById("nickIn");
  inp.addEventListener("input", () => { document.getElementById("nickCnt").textContent = `${inp.value.length}/${NICK_MAX}`; });
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") saveNickname(); });
  setTimeout(() => { inp.focus(); inp.select(); }, 50);
}
function saveNickname(value = document.getElementById("nickIn")?.value) {
  const v = String(value ?? "").trim().slice(0, NICK_MAX);
  store.setSetting("nickname", v);
  $sheet.hidden = true;
  render();
  toast(v ? `${v}님으로 부를게요` : "닉네임을 지웠어요");
}

function toast(text) {
  let t = document.querySelector(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.append(t); }
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 2200);
}

// ---------- 운동 시작 ----------
async function start(kind, title, items, file, { source = null, checked = false } = {}) {
  sfx.unlock();
  const again = (o = {}) => start(kind, title, items, file, { source, checked, ...o });
  if (kind !== "video") {
    if (!store.settings.source && !store.sync.sourceAsked) return openSourcePicker(() => again());
    const src = source || store.settings.source || "camera";
    // 트래커 모드인데 트래커가 준비 안 됐으면: 트래커 설정 / 카메라로 전환 고르기
    if (src !== "camera" && !checked) {
      if (!rig.ready) {
        toast("트래커 확인 중…");
        await rig.start();
        for (let i = 0; i < 15 && !rig.ready; i++) await new Promise((ok) => setTimeout(ok, 100));
      }
      if (!rig.ready) return showTrackerDialog(() => again({ source: "camera", checked: true }));
    }
    if (src !== "trackers" && !store.sync.cameraTip) return showCameraTip(() => again({ checked: true }));
  }
  runSession(defs, {
    kind, title, items, file, source,
    onClose: (saved) => { render(); if (saved) toast("기록을 저장했어요"); },
    onTrackerSetup: () => { ui.stack = [{ type: "trackers" }]; render(); },
  });
}
// ----- 처음 운동 시작할 때 한 번: 측정 방법 고르기 -----
const SRC_OPTS = [
  ["camera", "카메라", "폰 카메라로 관절을 인식해요. 18가지 운동 모두 가능", true],
  ["trackers", "트래커", "몸에 붙인 트래커로만 측정해요. 폰은 아무 데나 둬도 돼요"],
  ["both", "둘 다", "카메라와 트래커를 함께 써서 더 정확하게"],
];
const SRC_COACH = { camera: "폰만 있으면 바로 시작할 수 있어요!", trackers: "트래커를 연결하고 보정한 뒤에 시작해요", both: "트래커를 연결하고 보정하면 카메라와 함께 써요" };
let srcNext = null, srcPick = "camera";
function openSourcePicker(next) {
  srcNext = next; srcPick = "camera";
  const sh = $sheet.querySelector(".sheet");
  sh.classList.remove("tall");
  sh.dataset.kind = "source";
  renderSourcePicker();
  $sheet.hidden = false;
}
function renderSourcePicker() {
  $sheet.querySelector(".sheet").innerHTML = `
    <div class="src-pick">
      <h2>어떻게 측정할까요?</h2><p class="muted">처음 한 번만 물어봐요</p>
      <div class="g-opts">${SRC_OPTS.map(([v, t, d, rec]) => `<button class="g-opt${srcPick === v ? " on" : ""}" data-act="src-pick" data-val="${v}"><b>${t}${rec ? '<span class="g-tag">추천</span>' : ""}</b><span>${d}</span>${srcPick === v ? coach(SRC_COACH[v]) : ""}</button>`).join("")}</div>
      <p class="src-note"><b>설정 › 측정 방법</b>에서 언제든 바꿀 수 있어요</p>
      <button class="btn primary wide" data-act="src-ok">이걸로 시작</button>
    </div>`;
}
function confirmSource() {
  store.setSetting("source", srcPick);
  store.setSync({ sourceAsked: true });
  $sheet.hidden = true;
  const next = srcNext; srcNext = null;
  next?.(); // 트래커가 준비 안 됐으면 start()에서 트래커 설정 / 카메라로 전환을 물어봄
}
const coach = (text) => `<span class="g-coach"><img src="img/logo.svg" alt="">${esc(text)}</span>`;

// ----- 트래커 모드인데 트래커가 준비 안 됐을 때 -----
let trkDlgCamera = null;
function showTrackerDialog(useCamera) {
  trkDlgCamera = useCamera;
  document.querySelector(".toast")?.classList.remove("show");
  let dlg = document.getElementById("trkDlg");
  if (!dlg) { dlg = document.createElement("div"); dlg.id = "trkDlg"; dlg.className = "exit-wrap"; document.body.append(dlg); }
  const h = "⚠ 트래커를 찾을 수 없습니다", p = "트래커가 잘 연결됐는지 확인해주세요";
  dlg.innerHTML = `<div class="exit-dlg" role="dialog" aria-modal="true"><div class="trk-dlg-ico">${ICON.tracker}</div><h3>${h}</h3><p>${p}</p>
    <div class="exit-btns"><button class="btn" data-trkdlg="setup">트래커 설정</button><button class="btn primary" data-trkdlg="camera">카메라로 전환</button></div></div>`;
  dlg.hidden = false;
}
const hideTrackerDialog = () => { const d = document.getElementById("trkDlg"); if (d) d.hidden = true; trkDlgCamera = null; };
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-trkdlg]");
  if (!b) { if (e.target.id === "trkDlg") hideTrackerDialog(); return; }
  const cam = trkDlgCamera;
  hideTrackerDialog();
  if (b.dataset.trkdlg === "camera") return cam?.();
  $sheet.hidden = true; ui.tab = "home"; ui.stack = [{ type: "trackers" }]; render();
});

// ----- 처음 카메라 운동 전에 한 번: 폰 세우는 법 -----
let tipNext = null;
const PHONE_SVG = `<svg class="g-ill" viewBox="0 0 300 220" aria-hidden="true">
  <rect x="0" y="186" width="300" height="34" fill="#dbe9f5" stroke="none"/>
  <rect x="40" y="104" width="26" height="46" rx="5" fill="#0f2740" stroke="none"/><rect x="43" y="108" width="20" height="36" rx="2" fill="#1e9be8" stroke="none"/><rect x="49" y="150" width="8" height="36" fill="#8aa3b8" stroke="none"/>
  <path d="M66 126 L214 44 M66 126 L214 196" stroke="#1e9be8" stroke-width="2" stroke-dasharray="5 5"/>
  <circle cx="228" cy="62" r="12" fill="#0f2740" stroke="none"/>
  <path d="M228 76 L228 124 M228 124 L222 156 L226 184 M228 124 L236 156 L232 184 M228 88 L220 116 M228 88 L238 114" stroke="#0f2740" stroke-width="7"/>
  <path d="M74 208 L218 208" stroke="#1572b8" stroke-width="2"/><path d="M74 203 L74 213 M218 203 L218 213" stroke="#1572b8" stroke-width="2"/>
  <text x="146" y="202" text-anchor="middle" font-size="13" font-weight="700" fill="#1572b8" stroke="none">2~3m</text></svg>`;
function showCameraTip(next) {
  tipNext = next;
  $welcome.className = "welcome guide";
  $welcome.innerHTML = `
    <div class="g-head"><button class="g-x" data-act="tip-ok" aria-label="닫기">${ICON.close}</button></div>
    <h1 class="g-q">운동 전에<br>폰을 이렇게 세워주세요</h1><p class="g-qs">첫 카메라 운동 때 한 번만 보여줘요</p>
    <div class="g-ill-wrap">${PHONE_SVG}</div>
    <ol class="g-steps"><li>바닥이나 의자에 세로로 세워요 (허리 높이)</li><li>머리부터 발끝까지 화면에 다 나오게</li><li>운동마다 옆·정면 중 어느 쪽으로 설지 알려드려요</li></ol>
    <div class="g-foot"><button class="btn primary wide" data-act="tip-ok">알겠어요</button></div>`;
  $welcome.hidden = false;
}

// ----- 처음 실행: 초반 가이드 (운동 경험 → 집중 부위 → 하루 목표 → 맞춤 루틴) -----
const GUIDE = [
  { key: "level", q: "운동은 얼마나<br>해보셨나요?", sub: "난이도를 맞추는 데만 써요", opts: [
    ["easy", "처음이에요", "운동 자세도 잘 몰라요", "걱정 마세요, 자세는 제가 하나씩 알려드릴게요"],
    ["mid", "가끔 해요", "기본 동작은 알아요", "딱 좋아요! 자세는 제가 옆에서 봐드릴게요"],
    ["hard", "꾸준히 해요", "주 3회 이상 운동해요", "좋아요, 조금 더 빡세게 짜드릴게요"],
  ] },
  { key: "routine", q: "어디를 집중해서<br>운동하고 싶나요?", sub: "오늘의 루틴을 골라드릴게요", opts: [
    ["fullbody", "전신 골고루", "스쿼트·푸시업·플랭크", "처음이라면 전신부터가 제일 좋아요"],
    ["legs", "하체", "허벅지와 엉덩이", "하체는 큰 근육이라 운동 효과가 커요"],
    ["core", "코어", "복부와 허리 안정", "코어가 잡히면 다른 운동 자세도 좋아져요"],
    ["cardio", "체력 · 유산소", "짧고 숨차게", "짧게 끝내도 땀이 쭉 나요"],
    ["dumbbell", "상체", "덤벨 한 쌍이 있어야 해요", "덤벨이 없다면 전신 루틴의 푸시업부터!"],
  ] },
  { key: "min", q: "하루에 얼마나<br>운동할까요?", sub: "홈 달력의 목표 링이 이만큼 차요", opts: [
    [10, "10분", "가볍게 습관부터", "10분이라도 매일 하는 게 제일 중요해요"],
    [20, "20분", "무리 없이 꾸준히", "하루 20분이면 일주일에 2시간이 넘어요!", true],
    [30, "30분", "제대로 땀 흘리기", "30분이면 루틴 두 번도 거뜬해요"],
    [45, "45분 이상", "운동이 일상이에요", "멋져요, 쉬는 시간도 꼭 챙겨요"],
  ] },
];
const guide = { step: 0, level: null, routine: null, min: null };
const needGuide = () => !store.sync.guided && !store.history.length;
function showGuide() {
  Object.assign(guide, { step: 0, level: null, routine: null, min: null });
  $welcome.className = "welcome guide";
  renderGuide();
  $welcome.hidden = false;
}
function renderGuide() {
  const n = GUIDE.length;
  const head = `<div class="g-head">${guide.step ? `<button class="g-back" data-act="g-back" aria-label="이전">${ICON.back}</button>` : "<span></span>"}
    ${guide.step < n ? `<button class="g-skip" data-act="g-skip">건너뛰기</button>` : ""}</div>
    <div class="g-bar"><i style="width:${((guide.step + 1) / (n + 1)) * 100}%"></i></div>`;
  if (guide.step < n) {
    const g = GUIDE[guide.step], cur = guide[g.key];
    $welcome.innerHTML = `${head}<h1 class="g-q">${g.q}</h1><p class="g-qs">${g.sub}</p>
      <div class="g-opts scroll">${g.opts.map(([v, t, d, c, rec]) => `<button class="g-opt${cur === v ? " on" : ""}" data-act="g-pick" data-val="${v}"><b>${t}${rec ? '<span class="g-tag">추천</span>' : ""}</b><span>${d}</span>${cur === v ? coach(c) : ""}</button>`).join("")}</div>
      <div class="g-foot"><button class="btn primary wide" data-act="g-next" ${cur == null ? "disabled" : ""}>다음</button></div>`;
    return;
  }
  // 마지막: 고른 내용 요약 + 맞춤 루틴
  const base = routineById(guide.routine) || PRESETS[0];
  const r = scaled(base, guide.level || "easy");
  const lv = LEVELS.find((l) => l.id === r.level);
  const lvText = GUIDE[0].opts.find((o) => o[0] === guide.level)?.[1] || "-";
  const area = GUIDE[1].opts.find((o) => o[0] === guide.routine)?.[1] || "-";
  $welcome.innerHTML = `${head}<h1 class="g-q">${esc(greetName())}님에게 맞는<br>루틴이 준비됐어요</h1>
    <div class="g-sum"><div class="g-sum-h"><img src="img/logo.svg" alt="">${esc(base.name)} · ${lv?.name || ""}</div>
      <div class="g-grid"><div>운동 경험<b>${lvText}</b></div><div>집중 부위<b>${area}</b></div><div>하루 목표<b>${guide.min}분</b></div>
        <div>운동 수<b>${r.items.length}가지</b></div><div>세트<b>${totalSets(r)}세트</b></div><div>예상 시간<b>약 ${estimateMinutes(r, store.settings.restSec)}분</b></div></div></div>
    <ol class="g-list">${r.items.map((it) => `<li><span>${esc(exName(it.ex))}</span><span>${it.sets}×${amount(it)}</span></li>`).join("")}</ol>
    <div class="g-foot"><p class="g-note">루틴과 난이도는 홈에서 언제든 바꿀 수 있어요</p><button class="btn primary wide" data-act="g-done">좋아요, 시작할게요</button></div>`;
}
function endGuide(apply) {
  if (apply) {
    store.setToday(guide.routine, guide.level);
    store.setSetting("goalMin", guide.min);
  }
  store.setSync({ guided: true });
  hideWelcome();
  ui.tab = "home"; ui.stack = []; render();
  if (apply) toast("오늘의 루틴으로 정했어요");
}

const testItem = (ex) => (isHold(ex) ? { ex, sets: 1, sec: 30 } : { ex, sets: 1, reps: 10 });

// ---------- 이벤트 ----------
document.querySelector(".tabbar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  ui.tab = b.dataset.tab;
  ui.stack = [];
  render();
});

$view.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.tagName === "SELECT" || b.tagName === "INPUT") return;
  const { act, id, ex } = b.dataset;
  const top = ui.stack[ui.stack.length - 1];
  if (act?.startsWith("trk-") && onTrackerAct(act, b, render)) return;
  switch (act) {
    case "back": return pop();
    case "open-trackers": return push({ type: "trackers" });
    case "edit-nick": return openNickname();
    case "seg":
      if (b.dataset.key === "level") { top.level = b.dataset.val; return render(); }
      ui[b.dataset.key] = b.dataset.val; return render();
    case "settings": ui.confirmReset = false; return openSettings();
    case "start-today": { const r = todayRoutine(); return start("routine", r.name, r.items); }
    case "change-today": ui.tab = "workouts"; ui.wTab = "presets"; ui.stack = []; return render();
    case "start-test": return start("test", `자세 테스트: ${exName(ui.testEx)}`, [testItem(ui.testEx)]);
    case "open-record": return push({ type: "record", id });
    case "open-routine": {
      const lv = store.today.routine === id ? store.today.level : "easy";
      return push({ type: "routine", id, level: lv });
    }
    case "open-exercise": return push({ type: "exercise", ex });
    case "set-today": store.setToday(id, top.level); toast("오늘의 루틴으로 정했어요"); return render();
    case "start-routine": { const base = routineById(id); const r = scaled(base, base.custom ? "easy" : top.level); return start("routine", base.name, r.items); }
    case "ex-test": return start("test", `자세 테스트: ${exName(ex)}`, [testItem(ex)]);
    case "ex-free": return start("free", exName(ex), [{ ex, sets: 1 }]);
    case "ex-video": $video.dataset.ex = ex; return $video.click();
    case "new-routine": return push({ type: "editor", isNew: true, draft: { id: `c${Date.now()}`, name: "", custom: true, items: [{ ex: "squat", sets: 3, reps: 12 }] } });
    case "edit-routine": { const r = routineById(id); return push({ type: "editor", isNew: false, draft: structuredClone(r) }); }
    case "ed-add": syncEditor(); top.draft.items.push({ ex: "squat", sets: 3, reps: 12 }); return render();
    case "ed-del": syncEditor(); top.draft.items.splice(+b.dataset.i, 1); return render();
    case "ed-save": {
      syncEditor();
      const d = top.draft;
      if (!d.name.trim()) { top.error = "루틴 이름을 적어주세요"; return render(); }
      if (!d.items.length) { top.error = "운동을 하나 이상 넣어주세요"; return render(); }
      store.saveCustom({ ...d, name: d.name.trim(), custom: true });
      ui.stack.pop();
      if (top.isNew) ui.stack.push({ type: "routine", id: d.id, level: "easy" });
      toast("루틴을 저장했어요");
      return render();
    }
    case "delete-routine":
      if (!b.dataset.confirm) { b.dataset.confirm = "1"; b.classList.add("armed"); toast("한 번 더 누르면 삭제돼요"); return; }
      store.deleteCustom(top.draft.id); ui.stack = []; toast("루틴을 삭제했어요"); return render();
    case "delete-record":
      if (!b.dataset.confirm) { b.dataset.confirm = "1"; b.classList.add("armed"); toast("한 번 더 누르면 삭제돼요"); return; }
      store.deleteSession(id); ui.stack.pop(); toast("기록을 삭제했어요"); return render();
    case "form-ex": ui.formEx = ex; return render();
    case "open-calendar": return openCalendar(dayKey(new Date()));
    case "open-day": return openCalendar(b.dataset.day);
    case "week-today": ui.weekOffset = 0; ui.weekAnim = ""; return render();
    case "cal-prev": case "cal-next": {
      const d = new Date(ui.calY, ui.calM + (act === "cal-next" ? 1 : -1), 1);
      ui.calY = d.getFullYear(); ui.calM = d.getMonth();
      const last = new Date(ui.calY, ui.calM + 1, 0);
      const today = new Date();
      ui.calSel = dayKey(last > today ? today : last);
      return render();
    }
    case "cal-day": ui.calSel = b.dataset.day; return render();
    case "pick-ex": {
      const target = b.dataset.for;
      if (target === "test") return pickExercise(ui.testEx, (v) => { ui.testEx = v; render(); });
      const i = +b.dataset.i;
      syncEditor();
      const items = ui.stack[ui.stack.length - 1].draft.items;
      return pickExercise(items[i].ex, (v) => {
        const it = items[i];
        it.ex = v;
        if (isHold(v)) { it.sec = it.sec ?? 30; delete it.reps; } else { it.reps = it.reps ?? 12; delete it.sec; }
        render();
      });
    }
  }
});

// 차트 터치 → 값 표시
$view.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tip]");
  if (t) showTip(t);
});
function openCalendar(key) {
  const d = new Date(key + "T00:00:00");
  ui.tab = "records"; ui.rTab = "overview"; ui.stack = [];
  ui.calY = d.getFullYear(); ui.calM = d.getMonth(); ui.calSel = key;
  render();
}

// 홈 요일 줄: 좌우로 밀어 지난주/다음 주
let swipe = null;
$view.addEventListener("pointerdown", (e) => {
  if (e.target.closest("#weekSwipe")) swipe = { x: e.clientX, y: e.clientY };
});
$view.addEventListener("pointerup", (e) => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
  ui.weekOffset += dx < 0 ? 1 : -1;
  ui.weekAnim = dx < 0 ? "from-right" : "from-left";
  suppressClick = true;
  render();
});
let suppressClick = false;
$view.addEventListener("click", (e) => { if (suppressClick) { suppressClick = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);

function showTip(el) {
  const box = el.closest(".chart")?.querySelector(".tip");
  if (!box) return;
  box.textContent = el.dataset.tip;
  el.closest(".chart").querySelectorAll(".sel").forEach((x) => x.classList.remove("sel"));
  el.classList.add("sel");
}

$view.addEventListener("change", (e) => {
  const t = e.target;

});

function syncEditor() {
  const top = ui.stack[ui.stack.length - 1];
  if (top?.type !== "editor") return;
  const d = top.draft;
  d.name = document.getElementById("rName")?.value ?? d.name;
  top.error = null;
  document.querySelectorAll(".edit-row").forEach((row) => {
    const it = d.items[+row.dataset.i];
    if (!it) return;
    it.ex = row.querySelector(".picker").dataset.ex;
    const [sets, amt] = row.querySelectorAll("input");
    it.sets = Math.max(1, Math.min(10, parseInt(sets.value, 10) || 1));
    const a = Math.max(1, Math.min(300, parseInt(amt.value, 10) || 1));
    if (isHold(it.ex)) { it.sec = a; delete it.reps; } else { it.reps = a; delete it.sec; }
  });
}

$sheet.addEventListener("click", (e) => {
  if (e.target === $sheet) { $sheet.hidden = true; return render(); }
  const pk = e.target.closest("[data-pick]");
  if (pk) { $sheet.hidden = true; const cb = pickCb; pickCb = null; cb?.(pk.dataset.pick); return; }
  const b = e.target.closest("[data-act],[data-set]");
  if (!b) return;
  if (b.dataset.act === "close-sheet") { $sheet.hidden = true; return render(); }
  if (b.dataset.act === "src-pick") { srcPick = b.dataset.val; return renderSourcePicker(); }
  if (b.dataset.act === "src-ok") return confirmSource();
  if (b.dataset.act === "guide-again") { $sheet.hidden = true; return showGuide(); }
  if (b.dataset.act === "edit-nick") return openNickname();
  if (b.dataset.act === "save-nick") return saveNickname();
  if (b.dataset.act === "acct-in") { account.signIn().then(() => { if (account.user) toast("로그인했어요"); }); return; }
  if (b.dataset.act === "acct-out") {
    b.disabled = true; b.textContent = "로그아웃 중…";
    // 로그아웃 → 처음 화면(구글로 시작하기)으로
    account.signOut().then(() => { $sheet.hidden = true; ui.tab = "home"; ui.stack = []; render(); showWelcome(); });
    return;
  }
  if (b.dataset.act === "acct-sync") { account.sync().then((r) => { if (r) toast(r.added ? `기록 ${r.added}개를 가져왔어요` : "동기화했어요"); }); return; }
  if (b.dataset.act === "open-trackers") { $sheet.hidden = true; ui.stack.push({ type: "trackers" }); return render(); }
  if (b.dataset.act === "reset-data") {
    if (!ui.confirmReset) { ui.confirmReset = true; return openSettings(); }
    store.resetAll(); ui.confirmReset = false; $sheet.hidden = true; toast("기록을 모두 지웠어요"); return render();
  }
  if (b.dataset.set && b.tagName === "BUTTON") {
    const k = b.dataset.set;
    const v = typeof store.settings[k] === "number" ? Number(b.dataset.val) : b.dataset.val;
    store.setSetting(k, v);
    openSettings();
  }
});
$sheet.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.set) store.setSetting(t.dataset.set, t.checked);
});

$video.addEventListener("change", () => {
  const file = $video.files[0];
  const ex = $video.dataset.ex;
  $video.value = "";
  if (file) start("video", `영상 분석: ${exName(ex)}`, [{ ex, sets: 1 }], file);
});

// ---------- 시작 ----------
// 시작 화면: 앱을 켠 뒤 3초 동안 보여주고 사라짐 (?nosplash 로 끌 수 있음, ?tapstart 면 누를 때까지 기다림)
const $splash = document.getElementById("splash");
function hideSplash() {
  if (!$splash) return;
  $splash.classList.add("hide");
  setTimeout(() => $splash.remove(), 400);
}
if (new URLSearchParams(location.search).has("nosplash")) $splash?.remove();
else if ($splash && new URLSearchParams(location.search).has("tapstart")) {
  // 시연용(pc.html): 시작 화면이 저절로 사라지지 않고, 누르면 시작
  $splash.classList.add("tap");
  $splash.insertAdjacentHTML("beforeend", '<span class="splash-tap">화면을 누르면 시작해요</span>');
  const go = (e) => { if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return; removeEventListener("keydown", go); hideSplash(); };
  $splash.addEventListener("click", go, { once: true });
  addEventListener("keydown", go);
} else setTimeout(hideSplash, Math.max(0, 3000 - performance.now()));

let homeKey = "";
// 계정: 로그인돼 있으면 시작할 때 동기화. 상태가 바뀌면 설정 창·화면 다시 그림
account.onChange(() => {
  if (!$sheet.hidden && $sheet.querySelector(".sheet").dataset.kind === "settings") openSettings();
  // 홈 인사(이름)·기록이 바뀌었을 수 있으니 홈이면 다시 그림
  const key = `${account.user?.uid}|${account.user?.displayName}|${store.history.length}|${store.settings.nickname}`;
  if (key !== homeKey && !ui.stack.length && ui.tab === "home" && $sheet.hidden && account.status !== "signing") { homeKey = key; render(); }
});
// 시작 화면이 끝나기 전에 로그인 여부를 확인해서, 필요하면 '구글로 시작하기' 화면을 깔아둠
const $welcome = document.getElementById("welcome");
const forceWelcome = new URLSearchParams(location.search).has("welcome");
const forceGuide = new URLSearchParams(location.search).has("guide");
const G_LOGO = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
function renderWelcome() {
  const busy = account.status === "signing" || account.status === "syncing";
  $welcome.innerHTML = `
    <div class="w-top"><img src="img/logo.svg" alt=""><h1>자코자코</h1><p>오늘의 운동 습관</p></div>
    <div class="w-bottom">
      <button class="w-google" data-act="w-google" ${busy ? "disabled" : ""}>${G_LOGO}<span>${account.status === "signing" ? "로그인 중…" : account.status === "syncing" ? "기록 불러오는 중…" : "Google로 시작하기"}</span></button>
      ${account.error ? `<p class="w-err">${esc(account.error)}</p>` : ""}
      <button class="w-skip" data-act="w-skip">로그인 없이 시작하기</button>
    </div>`;
}
const greetName = () => store.settings.nickname || account.user?.displayName || "회원";
function renderNickAsk() {
  const name = (account.user?.displayName || "").slice(0, NICK_MAX);
  $welcome.innerHTML = `
    <div class="w-top"><img src="img/logo.svg" alt=""><h1 class="w-ask">어떻게 불러드릴까요?</h1>
      <label class="nick-input"><input id="wNick" maxlength="${NICK_MAX}" value="${esc(name)}" placeholder="닉네임" autocomplete="off"><span id="wCnt">${name.length}/${NICK_MAX}</span></label></div>
    <div class="w-bottom"><button class="btn primary wide" data-act="w-nick">시작하기</button><button class="w-skip" data-act="w-nick-skip">구글 이름 그대로 쓰기</button></div>`;
  const inp = document.getElementById("wNick");
  inp.addEventListener("input", () => { document.getElementById("wCnt").textContent = `${inp.value.length}/${NICK_MAX}`; });
}
function showWelcome() { $welcome.className = "welcome"; renderWelcome(); $welcome.hidden = false; }
/** 로그인·닉네임이 끝나면: 처음이면 초반 가이드, 아니면 홈 */
function afterWelcome() { render(); if (needGuide()) showGuide(); else hideWelcome(); }
function hideWelcome() { $welcome.classList.add("hide"); setTimeout(() => { $welcome.hidden = true; $welcome.classList.remove("hide"); }, 300); }
$welcome.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  if (b.dataset.act === "w-skip") { store.setSync({ skipLogin: true }); return afterWelcome(); }
  if (b.dataset.act === "tip-ok") { store.setSync({ cameraTip: true }); hideWelcome(); const next = tipNext; tipNext = null; return next?.(); }
  if (b.dataset.act === "g-pick") { const g = GUIDE[guide.step]; const v = b.dataset.val; guide[g.key] = g.key === "min" ? Number(v) : v; return renderGuide(); }
  if (b.dataset.act === "g-next") { if (guide[GUIDE[guide.step].key] != null) { guide.step++; renderGuide(); } return; }
  if (b.dataset.act === "g-back") { guide.step = Math.max(0, guide.step - 1); return renderGuide(); }
  if (b.dataset.act === "g-skip") return endGuide(false);
  if (b.dataset.act === "g-done") return endGuide(true);
  if (b.dataset.act === "w-google") {
    if (!account.available) { account.error = "이 버전에는 구글 로그인이 없어요 (앱에서만 돼요)"; renderWelcome(); return; }
    await account.signIn();
    if (!account.user) return renderWelcome();
    // 처음 로그인(계정에도 닉네임이 없음)이면 한 번만 닉네임 묻기
    if (!store.settings.nickname && !store.sync.askedNick) return renderNickAsk();
    toast(`${greetName()}님, 환영해요`); afterWelcome();
  }
  if (b.dataset.act === "w-nick" || b.dataset.act === "w-nick-skip") {
    const v = b.dataset.act === "w-nick" ? document.getElementById("wNick").value.trim().slice(0, NICK_MAX) : "";
    if (v) store.setSetting("nickname", v);
    store.setSync({ askedNick: true });
    toast(`${greetName()}님, 환영해요`); afterWelcome();
  }
});
account.onChange(() => { if (!$welcome.hidden && !$welcome.classList.contains("guide") && !document.getElementById("wNick")) renderWelcome(); });

account.init().catch((e) => console.warn(e)).finally(() => {
  if (forceWelcome || (account.available && !account.user && !store.sync.skipLogin)) showWelcome();
  else if (forceGuide || needGuide()) showGuide();
});

// ---------- 뒤로가기 · 종료 확인 ----------
// 안드로이드 뒤로가기: 열린 창 닫기 → 이전 화면 → 홈 → (홈에서) 종료 확인 팝업. 종료 전에 계정 동기화
let appPlugin = null;
const todayStats = () => {
  const today = dayKey(new Date());
  const list = store.history.filter((h) => dayKey(h.ts) === today);
  return { done: list.length > 0, min: Math.max(1, Math.round(list.reduce((s, h) => s + (h.durationSec || 0), 0) / 60)) };
};
function showExitDialog() {
  let dlg = document.getElementById("exitDlg");
  if (!dlg) { dlg = document.createElement("div"); dlg.id = "exitDlg"; dlg.className = "exit-wrap"; document.body.append(dlg); }
  const t = todayStats(), n = streak();
  dlg.innerHTML = t.done
    ? `<div class="exit-dlg" role="dialog" aria-modal="true"><div class="exit-ico">👋</div><h3>오늘도 수고했어요!</h3><p>내일 또 만나요.</p>
        <div class="exit-stat">🔥 연속 ${n}일 · 오늘 ${t.min}분</div>
        <div class="exit-btns"><button class="btn" data-exit="stay">더 있을래요</button><button class="btn primary" data-exit="quit">종료</button></div></div>`
    : `<div class="exit-dlg" role="dialog" aria-modal="true"><div class="exit-ico">🥺</div><h3>벌써 가시게요?</h3><p>오늘 운동을 아직 안 했어요.<br>정말 종료할까요?</p>
        <div class="exit-btns"><button class="btn" data-exit="quit">종료</button><button class="btn primary" data-exit="go">운동하러 가기</button></div></div>`;
  dlg.hidden = false;
}
const hideExitDialog = () => { const d = document.getElementById("exitDlg"); if (d) d.hidden = true; };
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-exit]");
  if (!b && e.target.id === "exitDlg") return hideExitDialog();
  if (!b) return;
  if (b.dataset.exit === "stay") return hideExitDialog();
  if (b.dataset.exit === "go") { hideExitDialog(); ui.tab = "home"; ui.stack = []; render(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  if (b.dataset.exit === "quit") {
    b.disabled = true; b.textContent = "저장 중…";
    if (account.user) await Promise.race([account.sync(), new Promise((r) => setTimeout(r, 4000))]); // 끄기 전 동기화 (최대 4초)
    appPlugin?.exitApp();
  }
});
function onBack() {
  const exitOpen = document.getElementById("exitDlg") && !document.getElementById("exitDlg").hidden;
  if (exitOpen) return hideExitDialog();
  const trkOpen = document.getElementById("trkDlg") && !document.getElementById("trkDlg").hidden;
  if (trkOpen) return hideTrackerDialog();
  if (document.body.classList.contains("in-session")) return document.getElementById("sClose")?.click(); // 운동 중: '끝낼까요?' 확인
  if (!$sheet.hidden) { $sheet.hidden = true; return render(); }
  if (!$welcome.hidden && $welcome.classList.contains("guide")) {
    if (tipNext) { tipNext = null; return hideWelcome(); }          // 폰 세우는 법: 닫기 (운동은 시작 안 함)
    if (guide.step > 0) { guide.step--; return renderGuide(); }      // 가이드: 이전 질문
    return showExitDialog();
  }
  if (!$welcome.hidden) return showExitDialog();
  if (ui.stack.length) return pop();
  if (ui.tab !== "home") { ui.tab = "home"; return render(); }
  showExitDialog();
}
if (globalThis.Capacitor?.isNativePlatform?.() && globalThis.Capacitor?.isPluginAvailable?.("App")) {
  import("./vendor/capacitor-core.js").then(({ registerPlugin }) => {
    appPlugin = registerPlugin("App");
    appPlugin.addListener("backButton", onBack);
  }).catch((e) => console.warn(e));
}
if (new URLSearchParams(location.search).has("exit")) setTimeout(showExitDialog, 800); // 화면 확인용

loadDefs().then(render).catch((e) => {
  console.error(e);
  $view.innerHTML = `<p class="error pad">운동 정보를 불러오지 못했어요: ${esc(e.message)}</p>`;
});
