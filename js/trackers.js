// 와이파이 모션 트래커(SlimeVR / 나래트래커) → 뼈대 → 카메라와 같은 33개 관절 좌표
//
// 흐름
//  1) 폰 안의 수신기(native/android/SlimeServer.java)가 트래커 6개의 회전값(쿼터니언)을 받음
//  2) 부위 지정: 가슴·골반·양 허벅지·양 정강이 (흔들어서 찾기)
//  3) 보정 (SlimeVR의 '전체 초기화' + '부착 방향 초기화'와 같은 원리)
//     - 똑바로 서기: 지금 자세를 '모든 뼈가 수직'인 기준으로 저장 → 트래커를 어떤 방향으로 붙였든 상관없음
//     - 스키 자세(무릎 굽히고 상체 숙이기): 트래커마다 '몸의 앞쪽'이 어느 쪽인지 알아냄
//       ※ 트래커는 저마다 수평 방향(요) 기준이 다름 (지자기 센서 없이 켜진 순간이 0°) → 반드시 트래커별로 따로 맞춰야 함
//  4) 매 순간: 기준 대비 회전 = 각 뼈의 방향 → 뼈 길이를 이어 붙여 3D 뼈대
//  5) 운동 판정은 카메라와 똑같은 YAML 규칙을 쓰도록, 3D 뼈대를 '옆(또는 정면)에서 찍은 사진'처럼 평면에 투영
//
// 좌표: 오른손 좌표계, y가 위 (SlimeVR 서버와 같음). 단위 m.

import { store } from "./store.js";

// ---------- 쿼터니언 [x, y, z, w] ----------
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
const qnorm = (q) => { const n = Math.hypot(...q) || 1; return q.map((v) => v / n); };
function qrot(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
const qaxis = (ax, deg) => { const h = (deg * Math.PI) / 360, s = Math.sin(h); return qnorm([ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(h)]); };
const qangle = (a, b) => { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI; };
/** a 방향을 b 방향으로 돌리는 최소 회전 */
function qfromTo(a, b) {
  const c = cross(a, b), d = dot(a, b);
  if (d < -0.9999) { const ax = Math.abs(a[0]) < 0.9 ? norm(cross(a, [1, 0, 0])) : norm(cross(a, [0, 1, 0])); return [...ax, 0]; }
  return qnorm([c[0], c[1], c[2], 1 + d]);
}

// 수평 회전(요): 위(y)축 둘레. heading = 위에서 본 방향각, qyaw(a)로 돌리면 heading이 a만큼 늘어남
const heading = (v) => Math.atan2(v[0], v[2]);
const qyaw = (rad) => [0, Math.sin(rad / 2), 0, Math.cos(rad / 2)];
/** 회전 q에서 위축 둘레로 돈 각도만 뽑기 (swing-twist 분해) */
const twistY = (q) => 2 * Math.atan2(q[1], q[3]);

// ---------- 벡터 ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const n = Math.hypot(...a) || 1; return mul(a, 1 / n); };
const flat = (a) => norm([a[0], 0, a[2]]);
const UP = [0, 1, 0], DOWN = [0, -1, 0];
// 보정 뒤 모든 부위가 함께 쓰는 '몸의 앞쪽' (보정한 순간 몸이 바라본 방향을 이 방향으로 맞춤)
const FWD = [0, 0, -1];
// 스키 자세에서 이만큼(약 11.5°)은 기울어야 그 트래커의 앞쪽을 믿을 수 있음
const MIN_TILT = 0.2;
const deg = (r) => (r * 180) / Math.PI;
const angle3 = (a, b) => deg(Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))));

// 펌웨어 쿼터니언(z가 위) → y가 위 (SlimeVR 서버의 AXES_OFFSET과 같음: x축으로 -90°)
const AXES = qaxis([1, 0, 0], -90);
export const toWorld = (raw) => qnorm(qmul(AXES, raw));
export const fromWorld = (q) => qnorm(qmul(qinv(AXES), q));

// ---------- 몸 부위 (SlimeVR BodyPart와 같은 구성, 최대 20개) ----------
// rest: 똑바로 서서 팔을 내린 자세(보정 1단계)에서 그 뼈가 향하는 방향
//   up: 몸통·목·머리 / down: 다리·팔·손 / fwd: 발 / out: 어깨(바깥쪽)
// x, y: 트래커 화면 몸 그림에서의 위치 (정면에서 본 사람, 사람의 왼쪽이 화면 오른쪽)
export const PARTS = [
  { id: "head", name: "머리", rest: "up", x: 100, y: 34 },
  { id: "neck", name: "목", rest: "up", x: 100, y: 66 },
  { id: "upper_chest", name: "윗가슴", rest: "up", x: 100, y: 92 },
  { id: "chest", name: "가슴", rest: "up", x: 100, y: 116 },
  { id: "waist", name: "허리", rest: "up", x: 100, y: 150 },
  { id: "hip", name: "골반", rest: "up", x: 100, y: 176 },
  { id: "l_shoulder", name: "왼쪽 어깨", rest: "out", side: 1, x: 128, y: 84 },
  { id: "r_shoulder", name: "오른쪽 어깨", rest: "out", side: -1, x: 72, y: 84 },
  { id: "l_upper_arm", name: "왼쪽 위팔", rest: "down", x: 146, y: 116 },
  { id: "r_upper_arm", name: "오른쪽 위팔", rest: "down", x: 54, y: 116 },
  { id: "l_lower_arm", name: "왼쪽 아래팔", rest: "down", x: 154, y: 162 },
  { id: "r_lower_arm", name: "오른쪽 아래팔", rest: "down", x: 46, y: 162 },
  { id: "l_hand", name: "왼손", rest: "down", x: 158, y: 200 },
  { id: "r_hand", name: "오른손", rest: "down", x: 42, y: 200 },
  { id: "l_thigh", name: "왼쪽 허벅지", rest: "down", x: 116, y: 228 },
  { id: "r_thigh", name: "오른쪽 허벅지", rest: "down", x: 84, y: 228 },
  { id: "l_shin", name: "왼쪽 정강이", rest: "down", x: 118, y: 304 },
  { id: "r_shin", name: "오른쪽 정강이", rest: "down", x: 82, y: 304 },
  { id: "l_foot", name: "왼발", rest: "fwd", x: 122, y: 360 },
  { id: "r_foot", name: "오른발", rest: "fwd", x: 78, y: 360 },
];
const PART = Object.fromEntries(PARTS.map((p) => [p.id, p]));
const LEGS = ["l_thigh", "r_thigh", "l_shin", "r_shin"];

const ARMS = ["l_upper_arm", "r_upper_arm", "l_lower_arm", "r_lower_arm"];
const TORSO_PARTS = ["upper_chest", "chest", "waist", "hip"];
// 스키 자세에서 그 뼈의 '위쪽'이 기우는 방향: +1 = 앞 (몸통·정강이), -1 = 뒤 (허벅지·앞으로 뻗은 팔)
const skiSign = (id) => (/thigh|arm|hand/.test(id) ? -1 : 1);
// 스키 자세에서 거의 안 기우는 부위(발·어깨 등)가 방향을 물려받을 이웃 부위
const INHERIT = {
  l_foot: ["l_shin"], r_foot: ["r_shin"], l_hand: ["l_lower_arm", "l_upper_arm"], r_hand: ["r_lower_arm", "r_upper_arm"],
  l_shoulder: TORSO_PARTS, r_shoulder: TORSO_PARTS, head: ["neck", ...TORSO_PARTS], neck: ["head", ...TORSO_PARTS],
};

// 트래커 개수 세트: 6개(다리용 / 팔용) · 10개(다리 + 팔). 팔·다리는 한쪽에 2개씩 (위팔·아래팔 / 허벅지·정강이)
export const SETS = [
  { id: "core", n: 6, name: "하체 세트", note: "가슴·골반 + 양다리 · 하체 운동", parts: ["chest", "hip", ...LEGS] },
  { id: "arms6", n: 6, name: "팔 세트", note: "가슴·골반 + 양팔 · 팔 운동", parts: ["chest", "hip", ...ARMS] },
  { id: "full", n: 10, name: "풀 바디 세트", note: "가슴·골반 + 양다리 + 양팔", parts: ["chest", "hip", ...LEGS, ...ARMS] },
  // 화면에는 안 보임 (테스트·확장용)
  { id: "all", n: 20, hidden: true, name: "전부 다", note: "", parts: PARTS.map((p) => p.id) },
];
// 예전 버전에서 고른 세트 → 지금 세트
const OLD_SETS = { lower: "core", enhanced: "core", arms: "full" };

// 펌웨어가 알려주는 부착 위치 번호 (SlimeVR SensorPosition)
const FW_POSITION = {
  1: "head", 2: "neck", 3: "upper_chest", 4: "chest", 5: "waist", 6: "hip", 7: "l_thigh", 8: "r_thigh", 9: "l_shin", 10: "r_shin",
  11: "l_foot", 12: "r_foot", 13: "l_lower_arm", 14: "r_lower_arm", 15: "l_upper_arm", 16: "r_upper_arm", 17: "l_hand", 18: "r_hand", 19: "l_shoulder", 20: "r_shoulder",
};

// 뼈 길이 (m) — SlimeVR 기본 체형(SkeletonConfigOffsets)과 비슷하게. 판정은 비율만 쓰므로 키 입력은 필요 없음
const BONE = { hipSeg: 0.18, waistSeg: 0.16, chestSeg: 0.17, neck: 0.1, head: 0.12, shoulderW: 0.36, hipW: 0.22, thigh: 0.43, shin: 0.43, upperArm: 0.27, lowerArm: 0.26, hand: 0.1 };
export const TORSO = BONE.hipSeg + BONE.waistSeg + BONE.chestSeg;

// 관절(랜드마크)마다 필요한 트래커 — 운동마다 트래커로 할 수 있는지 판단
const NEED = {
  shoulder: [["chest", "upper_chest"]], hip: [["hip", "waist", "chest", "upper_chest"]],
  knee: [["l_thigh"], ["r_thigh"]], ankle: [["l_shin"], ["r_shin"]],
  elbow: [["l_upper_arm"], ["r_upper_arm"]], wrist: [["l_lower_arm"], ["r_lower_arm"]],
  heel: [["l_foot"], ["r_foot"]], foot_index: [["l_foot"], ["r_foot"]],
};

// ---------- 수신원 ----------
class NativeSource {
  constructor() { this.listeners = new Set(); this.plugin = null; this.handle = null; }
  async start() {
    const { registerPlugin } = await import("./vendor/capacitor-core.js");
    this.plugin ??= registerPlugin("SlimeVR");
    this.handle ??= await this.plugin.addListener("state", (s) => this.emit(s));
    const s = await this.plugin.start();
    this.emit(s);
  }
  async stop() {
    await this.handle?.remove?.();
    this.handle = null;
    await this.plugin?.stop();
  }
  emit(s) { for (const f of this.listeners) f(s); }
}

/** 테스트용 가짜 트래커 20개 (?demo). 일부러 아무렇게나 붙인 것처럼 부착 방향·몸 방향을 무작위로 */
export function demoRigConfig() {
  const rnd = (i) => qnorm([Math.sin(i * 1.7), Math.cos(i * 2.3), Math.sin(i * 0.9 + 1), Math.cos(i * 1.1)]);
  return {
    yaw: 137,
    drift: {},  // 부위별 방향 틀어짐(°) — 테스트용
    off: Object.fromEntries(PARTS.map((p, i) => [p.id, rnd(i + 1)])),
    ids: Object.fromEntries(PARTS.map((p, i) => [p.id, `DE:MO:00:00:00:${i.toString(16).padStart(2, "0").toUpperCase()}/0`])),
  };
}

// 기준 자세에서 뼈 방향 (몸 기준 [앞, 위, 왼쪽])
const restBody = (p) => (p.rest === "up" ? [0, 1, 0] : p.rest === "down" ? [0, -1, 0] : p.rest === "fwd" ? [1, 0, 0] : [0, 0, p.side]);

/** 가짜 트래커 상태 (수신기가 보내는 것과 같은 모양) */
export function demoTrackerState(sim, scene, t, cfg, dirsOverride = null) {
  const dirs = dirsOverride || demoDirections(sim, scene, t);
  const yawQ = qaxis(UP, cfg.yaw);
  const toWorldDir = ([f, u, l]) => qrot(yawQ, norm([-l, u, -f])); // 몸 기준 → 월드 (앞 = -z, 왼쪽 = -x) → 몸 방향만큼 회전
  const trackers = PARTS.map((p, i) => {
    const w = toWorldDir(dirs[p.id] || restBody(p));
    let seg = qmul(qfromTo(toWorldDir(restBody(p)), w), yawQ);
    if (cfg.drift[p.id]) seg = qmul(qaxis(UP, cfg.drift[p.id]), seg);
    if (scene === `shake:${p.id}`) seg = qmul(qaxis([1, 0, 0], 40 * Math.sin(t * 14)), seg); // 흔들기
    const raw = fromWorld(qmul(seg, cfg.off[p.id]));
    return { id: cfg.ids[p.id], mac: cfg.ids[p.id].slice(0, 17), ip: `192.168.0.${20 + i}`, sensor: 0, connected: true, hasRot: true, age: 10, q: raw, battery: 0.95 - (i % 7) * 0.06, rssi: -50 - i, position: 0 };
  });
  return { running: true, trackers, ips: ["wlan0 192.168.0.5"] };
}

class DemoSource {
  constructor() { this.listeners = new Set(); this.scene = "stand"; this.cfg = demoRigConfig(); }
  setScene(s) { this.scene = s; this.t0 = performance.now(); }
  async start() {
    this.sim = await import("../test/sim.mjs");
    this.t0 = performance.now();
    clearInterval(this.iv);
    this.iv = setInterval(() => this.emit(demoTrackerState(this.sim, this.scene, (performance.now() - this.t0) / 1000, this.cfg)), 20);
  }
  async stop() { clearInterval(this.iv); }
  emit(s) { for (const f of this.listeners) f(s); }
}

/** 데모용: 운동별 가짜 자세 → 부위별 뼈 방향 [앞, 위, 왼쪽] */
export function demoDirections(sim, scene, t) {
  const { sidePose, frontPose, cycle } = sim;
  if (scene.startsWith("shake:")) scene = "stand";
  const k = scene === "stand" ? 0 : scene === "calib" || scene === "bow" ? Math.min(1, t / 0.6) : t < 1 ? 0 : cycle(((t - 1) % 2.6) / 2.6);
  const nth = Math.floor((t - 1) / 2.6), alt = nth % 2 === 0, d = nth % 3 === 2 ? 0.45 : 1, kd = k * d;
  const S = {
    stand: () => sidePose({}),
    // 스키 자세: 무릎 굽히고(무릎이 발끝 쪽으로) 상체 숙이고 두 팔은 앞으로
    calib: () => sidePose({ trunk: 30 * k, L: { hip: 55 * k, knee: 80 * k }, arm: { sh: 50 * k, el: 30 * k } }),
    bow: () => sidePose({ trunk: 30 * k, arm: { sh: 50 * k, el: 30 * k } }),
    squat: () => sidePose({ trunk: 40 * kd, L: { hip: 95 * kd, knee: 120 * kd } }),
    lunge: () => { const f = { hip: 80 * kd, knee: 90 * kd }, b = { hip: -25 * kd, knee: 100 * kd }; return sidePose({ trunk: 5 * kd, L: alt ? f : b, R: alt ? b : f }); },
    side_lunge: () => frontPose({ drop: 0.35 * kd, caveL: -0.35 * kd, legL: { abd: 30 }, legR: { abd: 30 } }),
    deadlift: () => sidePose({ trunk: 75 * kd, L: { hip: 10 * kd, knee: 15 * kd } }),
    glute_bridge: () => sidePose({ lying: -90, L: { hip: 70 * (1 - kd), knee: 110 } }),
    calf_raise: () => sidePose({ heelRise: 0.07 * kd }),
    wall_sit: () => sidePose({ L: { hip: 90 * Math.min(1, t / 2), knee: 90 * Math.min(1, t / 2) } }),
    high_knees: () => { const l = alt ? kd : 0, r = alt ? 0 : kd; return sidePose({ L: { hip: 105 * l, knee: 90 * l }, R: { hip: 105 * r, knee: 90 * r } }); },
    mountain_climber: () => { const l = alt ? kd : 0, r = alt ? 0 : kd; return sidePose({ lying: 90, L: { hip: 100 * l, knee: 100 * l }, R: { hip: 100 * r, knee: 100 * r }, arm: { sh: 90 } }); },
    leg_raise: () => sidePose({ lying: -90, L: { hip: 85 * kd } }),
    push_up: () => sidePose({ lying: 90, arm: { sh: 90, el: 115 * kd } }),
    plank: () => sidePose({ lying: 90, arm: { sh: 90, el: 90 } }),
    tricep_dip: () => sidePose({ arm: { sh: -20, el: 100 * kd } }),
    bicep_curl: () => sidePose({ arm: { sh: 0, el: 150 * kd } }),
    hammer_curl: () => sidePose({ arm: { sh: 0, el: 145 * kd } }),
    shoulder_press: () => frontPose({ arm: { abd: 75 + 100 * kd } }),
    lateral_raise: () => frontPose({ arm: { abd: 10 + 82 * kd } }),
    jumping_jack: () => frontPose({ arm: { abd: 10 + 165 * kd }, legL: { abd: 15 * k }, legR: { abd: 15 * k } }),
  };
  const pose = (S[scene] || S.squat)();
  const f = pose.flat;
  if (pose.view === "side") {
    const v = (a, b) => [b.x - a.x, b.y - a.y, 0];
    // 발: 발끝 방향을 기준 자세에서 수평이 되게 (sim의 발끝은 발목보다 살짝 아래)
    const foot = (s) => { const x = f[`${s}_toe`].x - f[`${s}_ankle`].x, y = f[`${s}_toe`].y - f[`${s}_ankle`].y; const a = Math.atan2(0.07, 0.15); return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), 0]; };
    const trunk = v(f.hip, f.shoulder);
    return {
      head: trunk, neck: trunk, upper_chest: trunk, chest: trunk, waist: trunk, hip: trunk,
      l_upper_arm: v(f.shoulder, f.left_elbow), r_upper_arm: v(f.shoulder, f.right_elbow),
      l_lower_arm: v(f.left_elbow, f.left_wrist), r_lower_arm: v(f.right_elbow, f.right_wrist),
      l_hand: v(f.left_elbow, f.left_wrist), r_hand: v(f.right_elbow, f.right_wrist),
      l_thigh: v(f.hip, f.left_knee), r_thigh: v(f.hip, f.right_knee),
      l_shin: v(f.left_knee, f.left_ankle), r_shin: v(f.right_knee, f.right_ankle),
      l_foot: foot("left"), r_foot: foot("right"),
    };
  }
  const v = (a, b) => [0, b.y - a.y, b.x - a.x]; // 정면 자세: x = 사람의 왼쪽
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const H = mid(f.hip_l, f.hip_r), Sh = mid(f.sh_l, f.sh_r);
  const trunk = v(H, Sh);
  return {
    head: trunk, neck: trunk, upper_chest: trunk, chest: trunk, waist: trunk, hip: trunk,
    l_upper_arm: v(f.sh_l, f.elbow_l), r_upper_arm: v(f.sh_r, f.elbow_r),
    l_lower_arm: v(f.elbow_l, f.wrist_l), r_lower_arm: v(f.elbow_r, f.wrist_r),
    l_hand: v(f.elbow_l, f.wrist_l), r_hand: v(f.elbow_r, f.wrist_r),
    l_thigh: v(f.hip_l, f.knee_l), r_thigh: v(f.hip_r, f.knee_r),
    l_shin: v(f.knee_l, f.ankle_l), r_shin: v(f.knee_r, f.ankle_r),
  };
}

// ---------- 트래커 묶음 + 뼈대 ----------
const SPINE_ROOT = ["hip", "waist", "chest", "upper_chest"];

class TrackerRig {
  constructor() {
    this.trackers = new Map();   // id → { ...상태, qw: 월드 쿼터니언, motion }
    this.running = false;
    this.error = null;
    this.ips = [];
    this.log = [];
    this.listeners = new Set();
    this.calib = null;           // { q0: {part: q}, yaw: {part: q} | null, done: bool }
    this.demo = typeof location !== "undefined" && new URLSearchParams(location.search).has("demo");
  }

  get assign() { return store.settings.trackerAssign || {}; }
  setAssign(part, id) {
    const a = { ...this.assign };
    for (const k of Object.keys(a)) if (a[k] === id) delete a[k]; // 한 트래커는 한 부위만
    if (id) a[part] = id; else delete a[part];
    store.setSetting("trackerAssign", a);
    this.calib = null;
    this.changed();
  }
  /** 고른 트래커 개수 세트 */
  get set() { const id = store.settings.trackerSet; return SETS.find((x) => x.id === (OLD_SETS[id] || id)) || SETS[0]; }
  setSet(id) { store.setSetting("trackerSet", id); this.calib = null; this.changed(); }
  /** 지금 세트의 부위 (세트 밖 부위는 지정돼 있어도 안 씀) */
  get parts() { const ids = new Set(this.set.parts); return PARTS.filter((p) => ids.has(p.id)); }
  inSet(part) { return this.set.parts.includes(part); }
  /** 세트에 다리 / 팔이 있는지 */
  get hasLegs() { return LEGS.every((p) => this.inSet(p)); }
  get hasArms() { return ARMS.every((p) => this.inSet(p)); }

  /** 수신 시작 (이미 켜져 있으면 그대로) */
  async start() {
    if (this.running) return;
    this.source ??= this.demo ? new DemoSource() : new NativeSource();
    this.source.listeners.add((s) => this.onState(s));
    try {
      if (!this.demo && !(globalThis.Capacitor?.isNativePlatform?.() || globalThis.androidBridge)) throw new Error("앱에서만 쓸 수 있어요 (웹 브라우저는 와이파이 트래커를 받을 수 없음)");
      await this.source.start();
      this.running = true;
      this.error = null;
    } catch (e) {
      this.error = String(e?.message || e);
    }
    this.changed();
  }
  async stop() {
    await this.source?.stop?.();
    this.running = false;
    this.changed();
  }

  onState(s) {
    const now = performance.now();
    this.ips = s.ips || this.ips;
    this.net = { packets: s.packets ?? 0, handshakes: s.handshakes ?? 0, lastFrom: s.lastFrom || null };
    if (s.log?.length) this.log = [...this.log, ...s.log].slice(-30);
    if (s.error) this.error = s.error;
    for (const t of s.trackers || []) {
      const prev = this.trackers.get(t.id);
      const qw = toWorld(t.q);
      let motion = prev?.motion ?? 0;
      if (prev?.qw && t.hasRot) {
        const dt = Math.max(10, now - prev.at) / 1000;
        motion = 0.85 * motion + 0.15 * Math.min(720, qangle(prev.qw, qw) / dt); // 초당 회전 각도 (평활)
      }
      this.trackers.set(t.id, { ...t, qw, motion, at: now });
      // 펌웨어가 부착 위치를 알려주면 자동 지정 (비어 있는 부위만)
      const part = FW_POSITION[t.position];
      if (part && !this.assign[part] && !Object.values(this.assign).includes(t.id)) this.setAssign(part, t.id);
    }
    for (const f of this.listeners) f();
  }
  changed() { for (const f of this.listeners) f(); }

  list() { return [...this.trackers.values()]; }
  tracker(part) { const id = this.inSet(part) && this.assign[part]; return id ? this.trackers.get(id) : null; }
  live(part) { const t = this.tracker(part); return t && t.connected && t.hasRot && t.age >= 0 && t.age < 1500 ? t : null; }
  partOf(id) { return Object.keys(this.assign).find((p) => this.assign[p] === id) || null; }
  get assignedCount() { return this.parts.filter((p) => this.assign[p.id]).length; }
  get liveCount() { return this.parts.filter((p) => this.live(p.id)).length; }
  /** 판정에 꼭 필요한 부위: 몸통 하나(골반·허리·가슴 중) + 세트에 있는 팔·다리 */
  get ready() {
    const limbs = [...(this.hasLegs ? LEGS : []), ...(this.hasArms ? ARMS : [])];
    return !!this.calib?.done && SPINE_ROOT.some((p) => this.live(p)) && limbs.every((p) => this.live(p));
  }
  /** 지금 가장 많이 움직이는 트래커 (흔들어서 찾기) */
  mostMoving(exclude = []) {
    let best = null;
    for (const t of this.trackers.values()) if (!exclude.includes(t.id) && t.connected && (!best || t.motion > best.motion)) best = t;
    return best && best.motion > 60 ? best : null;
  }

  /** 이 운동을 트래커로 할 수 있는지 (필요한 관절의 트래커가 지정돼 있는지)
   *  @param points 운동 정의의 requiredPoints (left_knee, front_ankle 등) */
  supports(points, ex = "") {
    const need = new Set(points.map((n) => n.replace(/^(left|right|front|back)_/, "")));
    if (ex === "calf_raise") need.add("heel"); // 발뒤꿈치 높이로 셈 → 발 트래커 필요
    const has = (p) => this.inSet(p) && !!this.assign[p];
    for (const j of need) {
      const groups = NEED[j];
      if (!groups) continue; // 코·귀 등은 몸통에서 계산
      if (!groups.every((alts) => alts.some(has))) return false;
    }
    return SPINE_ROOT.some(has);
  }

  // ---------- 보정 ----------
  /** 보정이 꼭 돼야 하는 부위: 세트의 몸통 + 팔·다리 */
  get mustParts() { return [...SPINE_ROOT.filter((p) => this.inSet(p) && this.assign[p]), ...(this.hasLegs ? LEGS : []), ...(this.hasArms ? ARMS : [])]; }

  /** 1단계: 똑바로 서서 팔을 내린 자세를 기준으로 저장
   *  only: 이 부위만 다시 맞춤 (운동 중 자동 재보정은 팔을 빼고 몸통·다리만)
   *  이미 2단계까지 했으면 다시 서기만 해도 됨: 처음 섰을 때와 비교해 트래커가 수평으로 돌아간 만큼(드리프트 + 몸을 돌린 만큼)을 부위별로 되돌림 */
  calibrateStand({ only = null } = {}) {
    const old = this.calib;
    const root = SPINE_ROOT.find((p) => this.live(p));
    if (!root) return { ok: false, msg: "골반이나 가슴 트래커가 연결돼 있어야 해요" };
    const keep = !!old?.yaw;
    const q0 = only && old ? { ...old.q0 } : {};
    const yaw = keep ? (only ? { ...old.yaw } : {}) : null;
    const missing = [];
    for (const p of this.parts) {
      if (only && !only.includes(p.id)) continue;
      const t = this.live(p.id);
      if (!t) { if (this.assign[p.id]) missing.push(p.name); continue; }
      if (keep && old.q0[p.id] && old.yaw[p.id]) yaw[p.id] = qnorm(qmul(old.yaw[p.id], qyaw(-twistY(qmul(t.qw, qinv(old.q0[p.id]))))));
      q0[p.id] = t.qw;
    }
    const done = !!yaw && this.mustParts.every((p) => !q0[p] || yaw[p]);
    this.calib = { q0, yaw, done, at: Date.now() };
    this.changed();
    return { ok: true, missing };
  }

  /** 2단계(스키 자세): 트래커마다 몸의 앞쪽 찾기
   *  무릎을 굽히고 상체를 숙이면 모든 뼈가 앞뒤로 기움 → 각 트래커가 '자기 기준으로 어느 쪽으로 기울었는지'가 곧 그 트래커가 보는 몸의 앞쪽.
   *  트래커마다 수평 방향 기준이 달라서, 한 트래커(허벅지)에서 구한 앞쪽을 다른 트래커에 쓰면 뼈대가 제각각 돌아감 */
  calibrateForward() {
    if (!this.calib) return { ok: false, msg: "먼저 똑바로 서서 1단계를 해주세요" };
    const q0 = this.calib.q0, must = this.mustParts;
    const gone = must.find((p) => q0[p] && !this.live(p));
    if (gone) return { ok: false, msg: `${PART[gone].name} 트래커 연결이 끊겼어요` };
    const yaw = {}, weak = [];
    for (const p of Object.keys(q0)) {
      const r = this.rawRel(p);
      if (!r) continue;
      const u = qrot(r, UP), s = skiSign(p);
      if (Math.hypot(u[0], u[2]) < MIN_TILT) { weak.push(p); continue; }
      yaw[p] = qyaw(heading(FWD) - heading([u[0] * s, 0, u[2] * s])); // 이 트래커 기준의 앞쪽 → 공통 앞쪽
    }
    const lack = weak.filter((p) => must.includes(p));
    if (lack.length || !SPINE_ROOT.some((p) => yaw[p])) {
      const msg = lack.some((p) => /thigh/.test(p)) ? "조금 더 앉아주세요 (무릎을 앞으로)"
        : lack.some((p) => /arm/.test(p)) && !lack.some((p) => !/arm/.test(p)) ? "두 팔을 앞으로 더 뻗어주세요"
        : lack.some((p) => /shin/.test(p)) ? "무릎을 발끝 쪽으로 더 내밀어주세요" : "상체를 조금 더 숙여주세요";
      return { ok: false, msg, lack };
    }
    // 거의 안 기운 부위(발·손·어깨 등)는 이어진 부위의 방향을 따름
    for (const p of weak) { const src = (INHERIT[p] || TORSO_PARTS).find((x) => yaw[x]); if (src) yaw[p] = yaw[src]; }
    this.calib.yaw = yaw;
    this.calib.done = true;
    this.changed();
    return { ok: true };
  }

  /** 기준 자세 대비 회전 — 그 트래커 자신의 좌표 기준 (보정 계산용) */
  rawRel(part) {
    const t = this.live(part), q0 = this.calib?.q0?.[part];
    return t && q0 ? qnorm(qmul(t.qw, qinv(q0))) : null;
  }
  /** 기준 자세 대비 회전 — 모든 부위 공통 좌표(앞 = FWD) 기준. 부착 방향·트래커별 방향 기준과 상관없음 */
  rel(part) {
    const r = this.rawRel(part);
    if (!r) return null;
    const y = this.calib.yaw?.[part];
    return y ? qnorm(qmul(qmul(y, r), qinv(y))) : r;
  }
  /** 기준 자세에서 그 뼈의 방향 */
  restDir(part) {
    const p = PART[part];
    if (p.rest === "up") return UP;
    if (p.rest === "down") return DOWN;
    if (p.rest === "fwd") return FWD;
    return mul(norm(cross(UP, FWD)), p.side); // 어깨: 바깥쪽
  }
  /** 지금 뼈 방향 */
  dir(part) {
    const r = this.rel(part);
    return r ? qrot(r, this.restDir(part)) : null;
  }
  fwdOf(part) { const r = this.rel(part); return r ? qrot(r, FWD) : null; }

  /** 연결된 트래커가 모두 가만히 있는지 */
  allStill() {
    const live = this.parts.map((p) => this.live(p.id)).filter(Boolean);
    return this.ready && live.every((t) => t.motion < 25);
  }

  /** 똑바로 선 채 가만히 있는지 (세트 시작 전 자동 재보정용) — 팔은 자유롭게 둬도 됨 */
  standingStill() {
    if (!this.calib) return false;
    let n = 0;
    const legs = this.hasLegs;
    for (const p of [...SPINE_ROOT, ...(legs ? LEGS : [])]) {
      const t = this.live(p);
      if (!t || !this.calib.q0[p]) { if (LEGS.includes(p)) return false; continue; }
      n++;
      if (angle3(this.dir(p), this.restDir(p)) > 15 || t.motion > 25) return false;
    }
    return n >= (legs ? 5 : 1);
  }
  /** 자동 재보정할 부위: 몸통·다리·발 (팔은 운동 사이 자세가 제각각이라 제외) */
  get bodyParts() { return ["head", "neck", ...SPINE_ROOT, ...LEGS, "l_foot", "r_foot"]; }

  // ---------- 3D 뼈대 ----------
  skeleton() {
    if (!this.calib?.done) return null;
    const R = (p) => this.rel(p);
    const root = SPINE_ROOT.find((p) => R(p));
    if (!root) return null;
    const fw = (p) => this.fwdOf(p);
    // 몸통 3마디: 골반 → 허리 → 가슴 → 어깨 중앙 (트래커가 없는 마디는 가까운 트래커로)
    const segDir = (...order) => { const p = order.find((x) => R(x)); return { p, up: qrot(R(p), UP), f: fw(p) }; };
    const pel = segDir("hip", "waist", "chest", "upper_chest");
    const mid1 = segDir("waist", "hip", "chest", "upper_chest");
    const top = segDir("upper_chest", "chest", "waist", "hip");
    const lH = norm(cross(pel.up, pel.f)), lC = norm(cross(top.up, top.f));
    const P = [0, 0, 0];
    const W1 = add(P, mul(pel.up, BONE.hipSeg)), W2 = add(W1, mul(mid1.up, BONE.waistSeg)), S = add(W2, mul(top.up, BONE.chestSeg));
    const hipL = add(P, mul(lH, BONE.hipW / 2)), hipR = add(P, mul(lH, -BONE.hipW / 2));
    // 다리
    const leg = (side, hip) => {
      const th = this.dir(`${side}_thigh`) || DOWN;
      const sh = this.dir(`${side}_shin`) || th;
      const knee = add(hip, mul(th, BONE.thigh));
      const ankle = add(knee, mul(sh, BONE.shin));
      let footF, footUp;
      if (R(`${side}_foot`)) { footF = this.dir(`${side}_foot`); footUp = qrot(R(`${side}_foot`), UP); }
      else { const fS = fw(`${side}_shin`) || pel.f; footF = norm(sub(fS, mul(sh, dot(fS, sh)))); footUp = mul(sh, -1); }
      return { hip, knee, ankle, heel: add(ankle, add(mul(footF, -0.05), mul(footUp, -0.06))), toe: add(ankle, add(mul(footF, 0.15), mul(footUp, -0.07))) };
    };
    const L = leg("l", hipL), Rr = leg("r", hipR);
    // 목·머리
    const nk = segDir("neck", "head", "upper_chest", "chest", "waist", "hip");
    const hd = segDir("head", "neck", "upper_chest", "chest", "waist", "hip");
    const neckTop = add(S, mul(nk.up, BONE.neck));
    const headC = add(neckTop, mul(hd.up, BONE.head * 0.6));
    const lHd = norm(cross(hd.up, hd.f));
    const nose = add(headC, add(mul(hd.f, 0.09), mul(hd.up, -0.02)));
    // 어깨·팔 (트래커 없는 팔은 몸통을 따라 내려뜨림 — 판정에는 안 씀)
    const arm = (side, sgn) => {
      const shD = this.dir(`${side}_shoulder`) || mul(lC, sgn);
      const sh = add(add(S, mul(top.up, -0.02)), mul(shD, BONE.shoulderW / 2));
      const ua = this.dir(`${side}_upper_arm`) || mul(top.up, -1);
      const el = add(sh, mul(ua, BONE.upperArm));
      const la = this.dir(`${side}_lower_arm`) || (R(`${side}_upper_arm`) ? ua : mul(top.up, -1));
      const wr = add(el, mul(la, BONE.lowerArm));
      const hn = this.dir(`${side}_hand`) || la;
      // 손: SlimeVR처럼 손목에서 살짝 앞으로 굽은 모양 (덤벨·컨트롤러를 쥔 자세, handDistanceY/Z) + 손가락 끝
      const fwdArm = norm(sub(top.f, mul(hn, dot(top.f, hn))));
      const hand = R(`${side}_hand`) ? add(wr, mul(hn, BONE.hand)) : add(wr, add(mul(hn, 0.05), mul(fwdArm, 0.04)));
      const finger = add(hand, add(mul(hn, 0.03), mul(fwdArm, 0.035)));
      return { sh, el, wr, hand, finger };
    };
    const aL = arm("l", 1), aR = arm("r", -1);
    const pts = {
      nose, left_ear: add(headC, mul(lHd, 0.07)), right_ear: add(headC, mul(lHd, -0.07)),
      left_shoulder: aL.sh, right_shoulder: aR.sh, left_elbow: aL.el, right_elbow: aR.el, left_wrist: aL.wr, right_wrist: aR.wr,
      left_hand: aL.hand, right_hand: aR.hand, left_finger: aL.finger, right_finger: aR.finger,
      left_hip: hipL, right_hip: hipR, left_knee: L.knee, right_knee: Rr.knee, left_ankle: L.ankle, right_ankle: Rr.ankle,
      left_heel: L.heel, right_heel: Rr.heel, left_foot_index: L.toe, right_foot_index: Rr.toe,
    };
    const extra = { waist: W1, chest: W2, neck: S, neck_top: neckTop, head: headC };
    // 바닥 맞추기: 가장 낮은 점이 y=0 (트래커만으로는 높이를 알 수 없어서 SlimeVR처럼 '몸은 바닥에 닿아 있다'고 가정)
    // 서 있을 땐 발(뒤꿈치·발끝) 기준, 누워 있을 땐 몸 전체에서 가장 낮은 점
    const upright = dot(pel.up, UP) > 0.5;
    const floorPts = upright ? [pts.left_heel, pts.right_heel, pts.left_foot_index, pts.right_foot_index] : Object.values(pts);
    const floor = Math.min(...floorPts.map((p) => p[1]));
    const lower = (p) => [p[0], p[1] - floor, p[2]];
    for (const k in pts) pts[k] = lower(pts[k]);
    for (const k in extra) extra[k] = lower(extra[k]);
    // 몸 기준 방향 (화면 투영용): 골반 앞쪽을 수평으로. 누워 있을 땐 몸통 방향을 앞쪽으로
    let fwdH = [pel.f[0], 0, pel.f[2]];
    if (Math.hypot(fwdH[0], fwdH[2]) < 0.3) fwdH = [pel.up[0], 0, pel.up[2]];
    fwdH = norm(fwdH);
    const leftH = norm(cross(UP, fwdH));
    // 실제로 트래커가 있는 관절 (화면 표시·판정용)
    const has = (p) => !!R(p);
    const tracked = {
      left_elbow: has("l_upper_arm"), right_elbow: has("r_upper_arm"),
      left_wrist: has("l_upper_arm") && has("l_lower_arm"), right_wrist: has("r_upper_arm") && has("r_lower_arm"),
      left_hand: has("l_hand"), right_hand: has("r_hand"), left_foot: has("l_foot"), right_foot: has("r_foot"),
      head: has("head") || has("neck"),
    };
    return { pts, ...extra, tracked, fwdH, leftH, lH, uH: pel.up };
  }

  /** 카메라 대신 쓸 '옆(또는 정면)에서 찍은 것 같은' 33개 관절 + 3D로만 알 수 있는 값 */
  landmarks(view = "side", { W = 720, H = 1280, facing = 1 } = {}) {
    const sk = this.skeleton();
    if (!sk) return null;
    const axis = view === "front" ? sk.leftH : mul(sk.fwdH, facing);
    const P = Object.fromEntries(Object.entries(sk.pts).map(([k, p]) => [k, { x: dot(p, axis), y: p[1] }]));
    const xs = Object.values(P).map((p) => p.x);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const s = (0.55 * H) / 1.75, base = H * 0.9;
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
    for (const [name, p] of Object.entries(P)) {
      const i = LM[name];
      if (i == null) continue;
      const vis = /elbow|wrist/.test(name) ? (sk.tracked[name] ? 0.99 : 0.05) : 0.99;
      lm[i] = { x: (W / 2 + (p.x - cx) * s) / W, y: (base - p.y * s) / H, z: 0, visibility: vis };
    }
    for (const i of [1, 2, 3, 4, 5, 6, 9, 10]) lm[i] = { ...lm[0] };
    // 손가락 점(17~22)은 손 끝 위치로 (보이는 정도는 손목과 같게)
    for (const [i, side] of [[17, "left"], [19, "left"], [21, "left"], [18, "right"], [20, "right"], [22, "right"]]) {
      const h = P[`${side}_hand`];
      lm[i] = { x: (W / 2 + (h.x - cx) * s) / W, y: (base - h.y * s) / H, z: 0, visibility: lm[LM[`${side}_wrist`]].visibility };
    }
    return { lm, W, H, derived: this.derived(sk) };
  }

  /** 3D에서 바로 계산한 값 (카메라로는 정면/옆 한쪽에서만 보이는 것) — 몸통 길이 = 200 단위 */
  derived(sk = this.skeleton()) {
    if (!sk) return {};
    const u = 200 / TORSO, p = sk.pts;
    // 무릎이 엉덩이-발목 선보다 몸 안쪽으로 들어간 정도 (+ = 안쪽)
    const kneeIn = (side, inward) => {
      const h = p[`${side}_hip`], k = p[`${side}_knee`], a = p[`${side}_ankle`];
      const ha = sub(a, h), t = Math.max(0, Math.min(1, dot(sub(k, h), ha) / (dot(ha, ha) || 1)));
      const dev = sub(k, add(h, mul(ha, t)));
      return dot(dev, mul(sk.lH, inward)) * u;
    };
    // 옆에서 본 엉덩이 각도 (정면 촬영 스쿼트에서 카메라 대신 사용)
    const sideAngle = (side) => {
      const f = sk.fwdH, P2 = (v) => [dot(v, f), v[1]];
      const a = P2(p[`${side}_shoulder`]), b = P2(p[`${side}_hip`]), c = P2(p[`${side}_knee`]);
      const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
      return deg(Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1)))));
    };
    const fl = sideAngle("left"), fr = sideAngle("right");
    const top = this.rel("chest") || this.rel("upper_chest") || this.rel("waist") || this.rel("hip");
    return {
      left_knee_in: kneeIn("left", -1), right_knee_in: kneeIn("right", 1),
      front_hip_angle: (fl + fr) / 2, front_hip_angle_left: fl, front_hip_angle_right: fr,
      trunk_lean_3d: top ? angle3(qrot(top, UP), UP) : 0,
    };
  }

  /** 화면에 그리기용 관절 각도 */
  jointAngles() {
    const sk = this.skeleton();
    if (!sk) return null;
    const p = sk.pts;
    const A = (a, b, c) => angle3(sub(p[a], p[b]), sub(p[c], p[b]));
    return {
      leftKnee: A("left_hip", "left_knee", "left_ankle"), rightKnee: A("right_hip", "right_knee", "right_ankle"),
      leftHip: A("left_shoulder", "left_hip", "left_knee"), rightHip: A("right_shoulder", "right_hip", "right_knee"),
      leftElbow: sk.tracked.left_wrist ? A("left_shoulder", "left_elbow", "left_wrist") : null,
      rightElbow: sk.tracked.right_wrist ? A("right_shoulder", "right_elbow", "right_wrist") : null,
      trunk: this.derived(sk).trunk_lean_3d,
    };
  }

  /** 3D 보기 기준 방향: 보정할 때 몸이 바라본 방향 */
  get viewForward() { return this.calib?.done ? FWD : null; }

  setDemoScene(s) { this.source?.setScene?.(s); }
}

const LM = {
  nose: 0, left_ear: 7, right_ear: 8, left_shoulder: 11, right_shoulder: 12, left_elbow: 13, right_elbow: 14,
  left_wrist: 15, right_wrist: 16, left_hip: 23, right_hip: 24, left_knee: 25, right_knee: 26,
  left_ankle: 27, right_ankle: 28, left_heel: 29, right_heel: 30, left_foot_index: 31, right_foot_index: 32,
};

export const rig = new TrackerRig();

/** 카메라 관절 + 트래커 뼈대 합치기 ('둘 다' 모드)
 *  카메라 화면 속 엉덩이 위치·몸통 크기에 트래커 뼈대를 맞춰 하체·몸통 관절을 바꿔 끼움 → 가려지거나 정면이라 안 보이는 각도도 정확 */
export function fuse(camLm, W, H) {
  const vis = (i) => camLm?.[i]?.visibility ?? 0;
  const ok = camLm && [11, 12, 23, 24].some((i) => vis(i) > 0.5);
  if (!ok) return null;
  const px = (i) => ({ x: camLm[i].x * W, y: camLm[i].y * H });
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const S = mid(px(11), px(12)), Hm = mid(px(23), px(24));
  const torsoPx = Math.hypot(S.x - Hm.x, S.y - Hm.y);
  const width = Math.max(Math.abs(px(11).x - px(12).x), Math.abs(px(23).x - px(24).x));
  const view = width / Math.max(torsoPx, 1) > 0.4 ? "front" : "side";
  const facing = px(0).x >= mid(px(7), px(8)).x ? 1 : -1;
  const t = rig.landmarks(view, { W, H, facing });
  if (!t) return null;
  // 트래커 뼈대의 몸통 길이·엉덩이 위치를 카메라에 맞춤
  const tp = (i) => ({ x: t.lm[i].x * W, y: t.lm[i].y * H });
  const tS = mid(tp(11), tp(12)), tH = mid(tp(23), tp(24));
  const tTorso = Math.hypot(tS.x - tH.x, tS.y - tH.y) || 1;
  const sideTorso = view === "side" ? Math.max(torsoPx, 1) : torsoPx;
  const k = sideTorso / tTorso;
  const out = camLm.map((l) => ({ ...l }));
  for (const i of [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) {
    const p = tp(i);
    out[i] = { x: (Hm.x + (p.x - tH.x) * k) / W, y: (Hm.y + (p.y - tH.y) * k) / H, z: 0, visibility: 0.98 };
  }
  return { lm: out, derived: t.derived, view };
}
