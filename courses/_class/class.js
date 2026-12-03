/**
 * 수업 도우미 - 과목 공용 몸통
 *
 * 과목마다 달라지는 것(이름, 암호, 컬렉션 이름, 강의 영상, 자기소개 질문)은
 * 각 과목 폴더의 course.js 에 있다. 이 파일은 그것을 읽어 움직인다.
 * 고칠 일이 생기면 여기 한 곳만 고치면 모든 과목에 반영된다.
 *
 * 학생은 가입하지 않는다. QR 을 찍고 성명·학번·암호만 넣으면 들어온다.
 * 다만 서버가 "누가 보냈는지" 구분하지 못하면 남의 답을 고칠 수 있으므로,
 * 뒤에서 익명 로그인을 걸어 각자에게 고유 번호(uid)를 준다.
 * 성명·학번은 그 번호에 붙는 이름표다.
 *
 * 교수 기능(문제 내기·결과 보기)은 암호가 아니라 구글 로그인으로 가른다.
 * 입장 암호는 학생도 아는 값이라 그것으로 교수를 가릴 수 없기 때문이다.
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import {
  getAuth,
  signInAnonymously,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  serverTimestamp,
  getDocs,
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject,
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-storage.js";

import { studentSiteRows, studentSitesMarkup, studentSitesCsv } from "./student-sites.js?v=20261108-domains";

import { firebaseConfig } from "./firebase-config.js";
import { isProfessorUser } from "../../professor.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const store = getStorage(app);

/* 과목 설정. index.html 이 course.js 를 먼저 읽어 window.COURSE 에 담아 둔다. */
const C = window.COURSE;
const OWN_SUBMISSIONS = ["mgmt", "ad", "cb"].includes(C.id);

const QUIZZES = C.id + "_quizzes";
const ANSWERS = C.id + "_answers";
const LOGS = C.id + "_log";
const FILMS_C = C.id + "_films";    // 강의 영상의 공개 여부. 교수만 고친다.
const BOOK_C = C.id + "_book";      // 교재 각 장의 공개 여부. 교수만 고친다.
const BOOK_DIR = "textbook/" + C.id; // 저장소(Storage) 안의 교재 자리. textbook/cb/02.html
const DECK_C = C.id + "_deck";      // 강의 슬라이드의 공개 여부. 교수만 고친다.
const DECK_DIR = "slides/" + C.id;  // 저장소 안의 슬라이드 자리. slides/cb/02.html
/* 예전에는 과목 구분 없이 textbook/02.html 하나를 세 과목이 같이 썼다.
   그대로 두면 광고학개론 2장을 올리는 순간 소비자행동론 2장을 덮는다.
   이제 과목별로 칸을 나눈다. 다만 이미 올려 둔 소비자행동론 것은 아직 옛 자리에
   있으므로, 새 칸에서 못 찾으면 옛 자리를 한 번 더 본다. 옥기고 나면 지울 다리다. */
const OLD_DIR = C.id === "cb";
const INTROS = C.id + "_intros";
const TASKS = C.id + "_tasks";      // 주간 과제. 교수가 낸다.
const WORKS = C.id + "_works";      // 낸 과제. 사진 한 장과 글.
const WORK_FILE_MAX_BYTES = 100 * 1024 * 1024;
const SCORES = C.id + "_scores";    // 과제 점수. 교수가 매긴다.
const ROSTER = C.id + "_roster";    // 수강생 명단. 이름·학번만. 로그인하면 읽힌다.
const PHONE = C.id + "_phone";      // 전화번호. 교수만 읽는다.

/* 강의 영상. 목록은 과목 설정에 있다. 썸네일 파일 이름(thumbs/01.jpg)이
   이 순서를 따르므로, 순서를 바꾸면 썸네일도 다시 그려야 한다. */
const FILMS = C.films || [];
       // 자기소개. 문서 이름이 곧 uid 라 한 사람 한 장이다.
const PHOTO_MAX = 1600;              // 긴 변. 강의실 스크린(1920)에 띄워도 견딘다
const PHOTO_RAW_MB = 15;             // 고르기 전 원본이 이보다 크면 받지 않는다
const SAY_MAX = C.intro.max || 500;
/* 입장 암호.
   course.js 의 pass 는 처음 값이다. 교수가 관리 화면에서 바꾸면 서버(course_config)에
   해시가 담기고, 그때부터는 그것만 통한다. 원문을 서버에 두지 않는 까닭은 소스나
   콘솔에서 그냥 읽히지 않게 하려는 것이다.
   다만 네 자리 숫자는 마음먹으면 뚫린다. 이것은 문고리이지 자물쇠가 아니다.
   실제 자물쇠는 명단과 서버 규칙이다. */
const PASS = C.pass;
const CONFIG = "course_config";
const KEY = C.id + "-who";
const SIDS = C.id + "-sids";         // 이 기기가 지금까지 쓴 학번들

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const state = {
  me: null,          // { name, sid }
  uid: null,
  user: null,
  isProfessor: false,
  quizzes: [],
  mine: {},          // quizId -> 내 답안
  all: [],           // 교수만 채운다
  view: "room",
  solving: null,
  making: false,
  logs: [],
  intro: null,       // 내 자기소개
  intros: [],        // 교수만 채운다
  pickedPhoto: null, // 아직 안 올린 사진 (줄여 놓은 것)
  pickedType: null,  // 그 사진의 종류
  introQ: "",        // 이름·학번 찾기
  introSort: "sid",  // sid | name | new
  introPage: 0,
  spoken: {},        // 발표를 마친 사람. 이 컴퓨터에만 남는다.
  attend: {},        // 임시 출석부  '날짜_학번' -> { mark }
  attendDay: "",     // 지금 보고 있는 수업 날짜
  films: {},         // 강의 영상 공개 여부. 없으면 공개로 본다.
  book: {},          // 교재 각 장의 공개 여부. 없으면 비공개로 본다.
  deck: {},          // 강의 슬라이드 공개 여부. 교재와 같이 없으면 비공개.
                     // 영상과 반대다. 아직 올리지 않은 장이 대부분이라,
                     // 기본을 공개로 두면 없는 파일을 여는 단추가 줄줄이 생긴다.
  roster: [],        // 수강생 명단 (이름·학번)
  rosterState: "wait",  // wait | ready | fail. 비었는지 못 읽었는지 가려 말해 주려는 것이다.
  gateHash: null,       // 교수가 바꾼 암호의 해시. 없으면 course.js 의 처음 값을 쓴다.
  pick: null,        // 문패에서 고른 사람
  tasks: [],         // 주간 과제
  works: {},         // 내가 낸 과제  taskId -> 자료
  sitesTask: "",
  sitesSearch: "",
  allWorks: [],      // 교수만 채운다
  taskNow: null,     // 지금 내고 있는 과제
  taskPhoto: null,   // 아직 안 올린 과제 사진
  taskAttachment: null,
  scores: {},        // 과제 점수  '과제ID_uid' -> { score, memo }
};

/* ── 작은 도우미 ──────────────────────────── */
let toastTimer = null;
function toast(msg, bad = false) {
  const el = $("toast");
  el.textContent = msg;
  el.className = "toast on" + (bad ? " bad" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = "toast" + (bad ? " bad" : ""); }, 2200);
}

function setNet(cls, msg) {
  $("net-dot").className = "dot" + (cls ? " " + cls : "");
  $("net-msg").textContent = msg;
}

const cleanName = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 20);
const cleanSid = (s) => String(s ?? "").replace(/[^0-9A-Za-z-]/g, "").slice(0, 20);

/* ── 어디서 냈는지 남기기 ──────────────────
   IP 는 브라우저가 스스로 알 수 없어 바깥에 한 번 물어본다.
   못 받아도 제출은 그대로 진행한다. 기록하려다 제출을 막으면 안 된다. */
let myIp = null;

async function findIp() {
  if (myIp !== null) return myIp;
  try {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 3500);
    const res = await fetch("https://api.ipify.org?format=json", { signal: stop.signal });
    clearTimeout(timer);
    const d = await res.json();
    myIp = String(d.ip || "").slice(0, 45);
  } catch {
    myIp = "";
  }
  return myIp;
}

/* 이 기기가 지금까지 어떤 학번으로 들어왔는지. 한 폰으로 여러 학번을 내면
   대리 제출을 의심할 근거가 된다. IP 는 강의실 와이파이면 모두 같아서
   이쪽이 훨씬 확실한 신호다. */
function seenSids() {
  try { return JSON.parse(localStorage.getItem(SIDS)) || []; } catch { return []; }
}
function noteSid(sid) {
  const list = seenSids();
  if (list.includes(sid)) return;
  list.push(sid);
  try { localStorage.setItem(SIDS, JSON.stringify(list.slice(-8))); } catch { /* 그만 */ }
}

async function writeLog(row) {
  try {
    await addDoc(collection(db, LOGS), {
      ...row, uid: state.uid, ip: await findIp(),
      ua: String(navigator.userAgent || "").slice(0, 180),
      t: serverTimestamp(),
    });
  } catch { /* 기록이 안 남아도 제출은 살린다 */ }
}

/* ── 문패 ─────────────────────────────────── */
function loadWho() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && d.name && d.sid ? { name: d.name, sid: d.sid } : null;
  } catch { return null; }
}
function saveWho(who) {
  try { localStorage.setItem(KEY, JSON.stringify(who)); } catch { /* 사생활 모드면 그만 */ }
}

/* 문패를 명단에서 고르는 방식으로 쓸지. 과목 설정에서 정한다. */
const USE_ROSTER = C.gate === "roster";

/* 목록에 학번을 통째로 보여 준다.
 *
 * 한때 뒤 네 자리만 내놓았다. 이 목록은 암호를 넣기 전에 보이므로 주소만
 * 알면 누구나 이름을 쳐서 볼 수 있기 때문이다. 그런데 잘린 번호로는 제
 * 것을 가려내기 어렵다는 것이 수업에서 드러났다. 뒷자리가 같은 사람이
 * 있으면 누가 누구인지 알 수 없다.
 *
 * 학번은 이름과 함께 출석부에 적히는 값이지 감출 것이 아니고, 이 목록에
 * 닿으려면 그 과목 주소를 알아야 한다. 고르는 쪽을 택했다.
 *
 * 과목 설정에 sidShow: "tail" 을 두면 뒤 네 자리만 보인다. */
function showSid(sid) {
  const v = String(sid ?? "");
  return C.sidShow === "tail" ? v.slice(-4) : v;
}

/* 이름으로 좁혀 보여 준다. 서른 명을 통째로 늘어놓으면 찾기가 더 어렵다.
   두 글자만 쳐도 대개 한 사람으로 좁혀진다. */
function drawPicks() {
  const box = $("gate-picks");
  if (!box) return;
  const q = ($("g-find")?.value || "").trim();
  const hit = q
    ? state.roster.filter((r) => String(r.name).includes(q) || String(r.sid).includes(q))
    : [];

  if (!state.roster.length) {
    const say = {
      wait: "명단을 불러오는 중입니다…",
      ready: "아직 명단이 올라오지 않았습니다. 담당 교수에게 말씀해 주세요.",
      fail: "명단을 읽지 못했습니다. 담당 교수에게 말씀해 주세요." +
            (state.rosterWhy ? ` (${state.rosterWhy})` : ""),
    }[state.rosterState] || "";
    box.innerHTML = `<p class="gate-none">${esc(say)}</p>`;
    return;
  }
  if (!q) {
    box.innerHTML = `<p class="gate-none">이름 한두 글자 또는 학번 뒤 네 자리를 넣으면 목록이 나옵니다.</p>`;
    return;
  }
  if (!hit.length) {
    box.innerHTML = `<p class="gate-none">찾는 사람이 없습니다. 이름이나 학번을 다시 확인해 주세요.</p>`;
    drawSelfWay(box);
    return;
  }
  box.innerHTML = hit.slice(0, 8).map((r) => `
    <button class="gate-pick" type="button" data-sid="${esc(r.sid)}">
      <b>${esc(r.name)}</b><span>${esc(showSid(r.sid))}</span>
    </button>`).join("");
  box.querySelectorAll("[data-sid]").forEach((el) => {
    el.addEventListener("click", () => {
      state.pick = state.roster.find((r) => String(r.sid) === el.dataset.sid) || null;
      showPicked();
    });
  });
}

/* 명단에 없는 사람이 빠져나갈 길.
 *
 * 첫 수업에 못 온 학생은 명단에 없다. 그렇다고 문 앞에서 돌려보내면 그 학생은
 * 아무것도 낼 수 없고, 교수는 그런 사람이 있었는지도 모른다. 그래서 이름과
 * 학번을 직접 넣고 들어오는 길을 낸다.
 *
 * 다만 명단을 고른 사람과 구별해 둔다. 나중에 교수가 명단에 넣을지 판단해야
 * 하기 때문이다. state.pick.self 가 그 표시다.
 */
function drawSelfWay(box) {
  const q = ($("g-find")?.value || "").trim();
  const wrap = document.createElement("div");
  wrap.className = "gate-self";
  wrap.innerHTML = `
    <p>명단에 없나요? 첫 수업에 못 오셨다면 그럴 수 있습니다.</p>
    <button class="gate-self-go" type="button">이름과 학번을 직접 넣기</button>
    <div class="gate-self-form" hidden>
      <input class="gate-self-name" type="text" maxlength="20" placeholder="성명"
             autocomplete="name" value="${esc(/^\d+$/.test(q) ? "" : q)}">
      <input class="gate-self-sid" type="text" maxlength="20" placeholder="학번"
             inputmode="numeric" value="${esc(/^\d+$/.test(q) ? q : "")}">
      <button class="gate-self-ok" type="button">이 이름으로 들어가기</button>
    </div>`;
  box.appendChild(wrap);

  const form = wrap.querySelector(".gate-self-form");
  wrap.querySelector(".gate-self-go").addEventListener("click", () => {
    form.hidden = false;
    wrap.querySelector(".gate-self-name").focus();
  });
  wrap.querySelector(".gate-self-ok").addEventListener("click", () => {
    const name = cleanName(wrap.querySelector(".gate-self-name").value);
    const sid = cleanSid(wrap.querySelector(".gate-self-sid").value);
    const err = $("gate-error");
    if (name.length < 2 || sid.length < 4) {
      err.textContent = "성명 두 글자, 학번 네 자리 이상을 넣어 주세요.";
      err.hidden = false;
      return;
    }
    err.hidden = true;
    state.pick = { name, sid, self: true };   // 스스로 넣었다는 표시
    showPicked();
  });
}

function showPicked() {
  const who = $("gate-who");
  if (!who) return;
  who.hidden = !state.pick;
  $("gate-find-row").hidden = Boolean(state.pick);
  if (state.pick) {
    $("gate-who-name").textContent = state.pick.name;
    $("gate-who-sid").textContent = state.pick.sid;
    setTimeout(() => $("g-pw")?.focus(), 60);
  }
  drawPicks();
}

if (USE_ROSTER) {
  $("g-find").addEventListener("input", drawPicks);
  $("gate-again").addEventListener("click", () => { state.pick = null; showPicked(); });
}

$("gate-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("gate-error");
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  const pw = $("g-pw").value.trim();

  let name, sid;
  if (USE_ROSTER) {
    if (!state.pick) return fail("명단에서 이름을 골라 주세요.");
    name = cleanName(state.pick.name);
    sid = cleanSid(state.pick.sid);
  } else {
    name = cleanName($("g-name").value);
    sid = cleanSid($("g-sid").value);
    if (name.length < 2) return fail("성명을 두 글자 이상 넣어 주세요.");
    if (sid.length < 4) return fail("학번을 확인해 주세요.");
  }
  // 교수가 바꾼 암호가 있으면 그것만 통한다. 없으면 처음 값을 쓴다.
  const ok = state.gateHash
    ? (await hashOf(pw)) === state.gateHash
    : pw === PASS;
  if (!ok) return fail("입장 암호가 다릅니다. 수업 시간에 알려 드린 숫자입니다.");

  err.hidden = true;
  // 명단에서 고르지 않고 스스로 넣고 들어온 사람은 표시해 둔다.
  // 교수 화면의 명단에서 '명단 밖'으로 보여, 넣을지 판단할 수 있게 한다.
  state.me = state.pick && state.pick.self
    ? { name, sid, self: true }
    : { name, sid };
  saveWho(state.me);
  noteSid(sid);
  enterRoom();
});

/* 교수는 학생 칸을 채우지 않는다. 구글 로그인만으로 지나간다.
   암호를 하나 더 만들어 봐야 학생도 아는 값이 되고, 서버 규칙은 어차피
   구글 이메일만 본다. 그래서 문패 옆에 통로를 따로 낸다. */
$("gate-prof").addEventListener("click", async () => {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (e) {
    const err = $("gate-error");
    err.textContent = sayAuth(e);
    err.hidden = false;
  }
});

$("who-out").addEventListener("click", async () => {
  if (state.me?.prof) {
    if (!confirm("교수 로그인을 풉니다.")) return;
    await signOut(auth);
    location.reload();
    return;
  }
  if (!confirm("나가면 다음에 이름과 학번을 다시 넣어야 합니다.")) return;
  try { localStorage.removeItem(KEY); } catch { /* 그만 */ }
  state.me = null;
  state.pick = null;
  showGate();
});

function showGate() {
  $("gate").hidden = false;
  if (USE_ROSTER) { showPicked(); }
  $("room").hidden = true;
  $("solve").hidden = true;
  $("g-pw").value = "";
}

function enterRoom() {
  $("gate").hidden = true;
  $("room").hidden = false;
  $("who-name").textContent = state.me.name;
  $("who-sid").textContent = state.me.sid;
  noteEntry();
  render();
}

/* 들어온 것을 한 번만 남긴다.
   문패를 한 번 지나면 다음부터는 그대로 들어오므로, 새로고침할 때마다 남기면
   기록이 그것으로 뒤덮인다. 이 탭을 닫기 전까지 한 번만 적는다.
   교수가 자기 화면을 여는 것은 남기지 않는다 — 볼 사람이 남길 필요가 없다. */
function noteEntry() {
  if (!state.me || state.me.prof) return;
  try {
    const mark = C.id + "-entered";
    if (sessionStorage.getItem(mark)) return;
    sessionStorage.setItem(mark, "1");
  } catch { /* 사생활 모드면 그때마다 남는다. 그편이 안 남는 것보다 낫다 */ }
  writeLog({ kind: "enter", name: state.me.name, sid: state.me.sid });
}

/* ── QR ───────────────────────────────────── */
$("qr-big").addEventListener("click", () => { $("qr-full").hidden = false; });
$("qr-x").addEventListener("click", () => { $("qr-full").hidden = true; });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("qr-full").hidden) $("qr-full").hidden = true;
});
/* 접었으면 펼 수도 있어야 한다. 새로고침해야만 돌아온다면 그것은 길이 아니다. */
$("qr-hide").addEventListener("click", () => {
  $("qr-band").classList.add("folded");
  $("qr-open").hidden = false;
  toast("QR 을 접었습니다");
});
$("qr-open").addEventListener("click", () => {
  $("qr-band").classList.remove("folded");
  $("qr-open").hidden = true;
});
$("qr-copy").addEventListener("click", async () => {
  const url = C.url;
  try {
    await navigator.clipboard.writeText(url);
    toast("주소를 복사했습니다");
  } catch {
    toast("복사가 막혀 있습니다. 주소창에서 직접 복사해 주세요.", true);
  }
});

/* 자기소개를 배너로 접어 두는 과목이 있다. 첫 화면에 낼 것이 통째로 펼쳐져
   있으면 그 위의 그림과 아래의 문제가 다 밀려나기 때문이다. 배너가 없는
   과목은 이 자리를 그냥 지나간다. */
(function foldIntro() {
  const open = $("intro-open");
  const box = $("intro");
  if (!open || !box) return;
  open.addEventListener("click", () => {
    const off = box.classList.toggle("folded");
    open.setAttribute("aria-expanded", String(!off));
  });
})();

/* ── 로그인 ───────────────────────────────── */
$("p-signin").addEventListener("click", async () => {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (e) {
    toast(sayAuth(e), true);
  }
});

/* 로그인이 어긋났을 때 무엇이 잘못됐는지 말해 준다. 잠자코 있으면
   교수는 화면이 멈춘 줄로만 알고 손쓸 데가 없다. */
function sayAuth(e) {
  const code = (e && e.code) || "";
  if (code === "auth/popup-closed-by-user") return "로그인 창을 닫으셨습니다.";
  if (code === "auth/cancelled-popup-request") return "로그인 창이 이미 떠 있습니다.";
  if (code === "auth/popup-blocked") return "브라우저가 로그인 창을 막았습니다. 팝업을 허용해 주세요.";
  if (code === "auth/unauthorized-domain") {
    return "이 주소가 Firebase 에 등록되어 있지 않습니다. "
      + "Authentication ▸ Settings ▸ 승인된 도메인에 yeonsung-ac.github.io 를 넣어야 합니다.";
  }
  if (code === "auth/network-request-failed") return "인터넷이 끊겼습니다. 연결을 확인해 주세요.";
  return "로그인하지 못했습니다 (" + (code || "알 수 없음") + ")";
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    // 아무도 아닌 상태. 익명으로라도 들어가야 제출이 가능하다.
    try {
      await signInAnonymously(auth);
    } catch (e) {
      setNet("err", "연결하지 못했습니다. Firebase 익명 로그인이 켜져 있는지 확인해 주세요.");
    }
    return;
  }
  state.user = user;
  state.uid = user.uid;
  state.isProfessor = isProfessorUser(user);
  setNet("on", state.isProfessor ? "교수로 연결됨" : "연결됨");
  $("prof").hidden = !state.isProfessor;
  $("prof-login").hidden = state.isProfessor;
  if (state.isProfessor) $("prof-who").textContent = user.email;
  // 교수는 문패를 지나지 않고 바로 들어온다. 강의실 컴퓨터에 이름이 남지
  // 않도록 이 이름표는 localStorage 에 저장하지 않는다.
  if (state.isProfessor && !state.me) {
    state.me = { name: user.displayName || "교수", sid: "담당", prof: true,
                 email: user.email || "" };
    enterRoom();
  }

  /* 구글로 들어왔는데 교수로 인정되지 않으면, 여태 아무 말 없이 문패에
     머물렀다. 화면이 멈춘 것과 구별이 안 된다. 까닭을 적어 준다. */
  if (!user.isAnonymous && !state.isProfessor) {
    const err = $("gate-error");
    if (err) {
      err.textContent = !user.emailVerified
        ? (user.email || "그 계정") + " 은 구글이 아직 확인하지 않은 주소입니다."
        : (user.email || "그 계정") + " 은 교수 계정이 아닙니다. "
          + "학교 계정(dasahee@yeonsung.ac.kr)으로 다시 로그인해 주세요.";
      err.hidden = false;
    }
  }

  watchQuizzes();
  watchAnswers();
  watchIntros();
  watchConfig();
  watchTasks();
  watchWorks();
  watchScores();
  watchFilms();
  watchBook();
  watchDeck();
  if (USE_ROSTER) watchRoster();
  if ($("p-attend")) watchAttend();   // 출석부는 경영학원론만 쓴다
  watchSpoken();
  if (state.isProfessor) watchLogs();
  render();
});

/* ── 자료 지켜보기 ────────────────────────── */
let stopQuizzes = null;
let stopAnswers = null;

function watchQuizzes() {
  if (stopQuizzes) return;
  stopQuizzes = onSnapshot(
    query(collection(db, QUIZZES), orderBy("week", "asc")),
    (snap) => {
      state.quizzes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      render();
    },
    () => setNet("err", "문제를 불러오지 못했습니다")
  );
}

function watchAnswers() {
  if (stopAnswers) stopAnswers();
  state.all = [];
  state.mine = {};
  state.answersStatus = "loading";
  // Firestore rules reject an unfiltered student query; they do not filter results.
  stopAnswers = onSnapshot(
    ownRecords(ANSWERS),
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      state.all = rows;
      state.mine = {};
      rows.forEach((r) => { if (r.uid === state.uid) state.mine[r.quizId] = r; });
      state.answersStatus = "ready";
      render();
    },
    () => {
      state.answersStatus = "error";
      if (OWN_SUBMISSIONS) setNet("err", "답안을 불러오지 못했습니다. 새로고침해 주세요.");
      refreshStudentInbox();
    }
  );
}

function ownRecords(name) {
  const records = collection(db, name);
  return OWN_SUBMISSIONS && !state.isProfessor
    ? query(records, where("uid", "==", state.uid))
    : records;
}

/* 자기소개.
   학생은 규칙상 남의 것을 목록으로 못 읽는다. 그래서 학생은 자기 문서 하나만,
   교수는 컬렉션 전체를 지켜본다. 질의를 나누지 않으면 학생 쪽이 통째로 막힌다. */
let stopIntros = null;

function watchIntros() {
  if (stopIntros) stopIntros();
  if (state.isProfessor) {
    state.intros = [];
    state.introsStatus = "loading";
    stopIntros = onSnapshot(
      collection(db, INTROS),
      (snap) => {
        state.intros = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        state.introsStatus = "ready";
        if (state.view === "intro") renderIntroAll();
        refreshStudentInbox();
      },
      () => { state.introsStatus = "error"; refreshStudentInbox(); }
    );
    return;
  }
  stopIntros = onSnapshot(
    doc(db, INTROS, state.uid),
    (snap) => { state.intro = snap.exists() ? snap.data() : null; renderIntro(); },
    () => { /* 아직 없거나 못 읽는 것은 정상이다 */ }
  );
}

/* 강의 영상 공개 여부.
   문서가 없으면 공개로 본다. 열세 개를 일일이 켜 두어야 보이는 것보다,
   기본은 보이고 감출 것만 꺼 두는 편이 손이 덜 간다. */
/* 수강생 명단.
   문패에서 이름을 고르게 하려면 화면이 목록을 갖고 있어야 한다.
   전화번호는 여기 없다. 교수 화면에서 따로 읽는다. */
/* 주간 과제. 열린 것만 학생에게 보인다. */
let stopTasks = null;
let stopWorks = null;

function watchTasks() {
  if (stopTasks) return;
  stopTasks = onSnapshot(
    query(collection(db, TASKS), orderBy("week", "asc")),
    (snap) => {
      state.tasks = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderTasks();
      refreshStudentInbox();
    },
    () => { /* 아직 없을 수 있다 */ }
  );
}

function watchWorks() {
  if (stopWorks) stopWorks();
  state.allWorks = [];
  state.works = {};
  state.worksStatus = "loading";
  renderTasks();
  // Students request only their own records; professors retain the full list.
  stopWorks = onSnapshot(
    ownRecords(WORKS),
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      state.allWorks = rows;
      state.works = {};
      rows.forEach((r) => { if (r.uid === state.uid) state.works[r.taskId] = r; });
      state.worksStatus = "ready";
      renderTasks();
      if (state.view === "works") renderWorksAll();
      if (state.isProfessor && state.view === "student-sites") renderStudentSites();
      refreshStudentInbox();
    },
    () => { state.worksStatus = "error"; renderTasks(); refreshStudentInbox(); if (state.isProfessor && state.view === "student-sites") renderStudentSites(); }
  );
}

/* 과제 점수.
   낸 과제 문서 안에 두면 학생이 자기 점수를 고칠 수 있다. 그래서 따로 둔다.
   학생은 자기 것만, 교수는 전부 읽힌다. 질의는 같다. */
let stopScores = null;

function watchScores() {
  if (stopScores) stopScores();
  state.scores = {};
  state.scoresStatus = "loading";
  stopScores = onSnapshot(
    ownRecords(SCORES),
    (snap) => {
      state.scores = {};
      snap.docs.forEach((d) => { state.scores[d.id] = d.data(); });
      state.scoresStatus = "ready";
      renderTasks();
      if (state.view === "works") renderWorksAll();
      refreshStudentInbox();
    },
    () => {
      state.scoresStatus = "error";
      if (OWN_SUBMISSIONS) setNet("err", "점수와 피드백을 불러오지 못했습니다. 새로고침해 주세요.");
      refreshStudentInbox();
    }
  );
}

/* 암호를 견주는 자리.
   원문을 주고받지 않고 해시로만 견준다. 브라우저가 자체로 SHA-256 을 해 준다. */
async function hashOf(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

let stopConfig = null;

function watchConfig() {
  if (stopConfig) return;
  stopConfig = onSnapshot(
    doc(db, CONFIG, C.id),
    (snap) => { state.gateHash = snap.exists() ? (snap.data().hash || null) : null; },
    () => { /* 못 읽으면 처음 값을 쓴다 */ }
  );
}

let stopRoster = null;

function watchRoster() {
  if (stopRoster) return;
  stopRoster = onSnapshot(
    collection(db, ROSTER),
    (snap) => {
      state.roster = snap.docs
        .map((d) => ({ sid: d.id, ...d.data() }))
        .sort((a, b) => String(a.name).localeCompare(String(b.name), "ko"));
      state.rosterState = "ready";
      drawPicks();
      render();
    },
    (e) => {
      // 규칙이 아직 안 올라갔거나 로그인이 안 된 것이다. 그 말을 화면에 해 준다.
      state.rosterState = "fail";
      state.rosterWhy = e?.code || "";
      drawPicks();
    }
  );
}

let stopFilms = null;

let stopDeck = null;

function watchDeck() {
  if (stopDeck) return;
  stopDeck = onSnapshot(
    collection(db, DECK_C),
    (snap) => {
      const got = {};
      snap.docs.forEach((d) => { got[d.id] = d.data(); });
      state.deck = got;
      renderFilms();
    },
    () => { /* 못 읽어도 기본값(비공개)으로 보여 준다 */ }
  );
}

let stopBook = null;

function watchBook() {
  if (stopBook) return;
  stopBook = onSnapshot(
    collection(db, BOOK_C),
    (snap) => {
      const got = {};
      snap.docs.forEach((d) => { got[d.id] = d.data(); });
      state.book = got;
      renderFilms();
    },
    () => { /* 못 읽어도 기본값(비공개)으로 보여 준다 */ }
  );
}

function watchFilms() {
  if (stopFilms) return;
  stopFilms = onSnapshot(
    collection(db, FILMS_C),
    (snap) => {
      const got = {};
      snap.docs.forEach((d) => { got[d.id] = d.data(); });
      state.films = got;
      renderFilms();
    },
    () => { /* 못 읽어도 기본값(공개)으로 보여 준다 */ }
  );
}

let stopLogs = null;

function watchLogs() {
  if (stopLogs) return;
  stopLogs = onSnapshot(
    query(collection(db, LOGS), orderBy("t", "desc")),
    (snap) => {
      state.logs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (state.view === "log") renderLog();
    },
    () => { /* 교수가 아니면 못 읽는 것이 정상이다 */ }
  );
}

/* 무엇이 수상한가.
   IP 는 강의실 와이파이면 모두 같게 나오므로 그것만으로는 못 가린다.
   가장 확실한 신호는 '한 기기에서 여러 학번이 나온 것' 이다. */
function suspects(logs) {
  const byDevice = new Map();
  const bySid = new Map();
  logs.forEach((l) => {
    if (!l.sid || !l.uid) return;
    if (!byDevice.has(l.uid)) byDevice.set(l.uid, new Set());
    byDevice.get(l.uid).add(l.sid);
    if (!bySid.has(l.sid)) bySid.set(l.sid, new Set());
    bySid.get(l.sid).add(l.uid);
  });

  const out = [];
  byDevice.forEach((sids, uid) => {
    if (sids.size > 1) {
      out.push({ level: "high", head: "한 기기에서 여러 학번",
                 body: [...sids].join(", "),
                 tail: "기기 " + uid.slice(0, 8) + " · 대리 제출일 수 있습니다" });
    }
  });
  bySid.forEach((uids, sid) => {
    if (uids.size > 1) {
      out.push({ level: "mid", head: "한 학번이 여러 기기",
                 body: sid,
                 tail: uids.size + "대에서 제출 · 기기를 바꿨거나 대신 냈을 수 있습니다" });
    }
  });
  return out;
}

/* ── 채점 ─────────────────────────────────── */
function grade(quiz, picks) {
  let right = 0;
  let gradable = 0;
  quiz.questions.forEach((q, i) => {
    if (q.type !== "choice") return;
    gradable += 1;
    if (Number(picks[i]) === Number(q.answer)) right += 1;
  });
  return { right, gradable };
}

/* ── 목록 그리기 ──────────────────────────── */
function statusOf(q) {
  if (q.state === "open") return q.mode === "live" ? "live" : "open";
  return "shut";
}

function render() {
  if (!state.me) { showGate(); return; }
  if (state.view === "solve") return;

  $("gate").hidden = true;
  $("room").hidden = false;
  $("solve").hidden = true;

  // QR 은 강의실 스크린에 띄우는 물건이다. 학생은 그것을 찍고 들어온 사람이라
  // 다시 보여 줄 까닭이 없다. 좁은 폰 화면에서 첫 판을 통째로 차지해 버린다.
  $("qr-band").hidden = !state.isProfessor;
  $("qr-open").hidden = !state.isProfessor || !$("qr-band").classList.contains("folded");

  const open = state.quizzes.filter((q) => q.state === "open");
  const liveOne = open.find((q) => q.mode === "live" && !state.mine[q.id]);

  const live = $("live");
  if (liveOne) {
    live.hidden = false;
    $("live-title").textContent = liveOne.title;
    $("live-sub").textContent = `${liveOne.week}주차 · ${liveOne.questions.length}문항`;
    $("live-go").onclick = () => openSolve(liveOne.id);
  } else {
    live.hidden = true;
  }

  const list = $("quiz-list");
  const seen = state.quizzes.filter((q) => q.state === "open" || state.mine[q.id]);
  $("quiz-empty").hidden = seen.length > 0;
  list.innerHTML = seen.map((q) => {
    const mine = state.mine[q.id];
    const st = statusOf(q);
    const pill = mine
      ? `<span class="pill done">제출함${mine.gradable ? ` · ${mine.right}/${mine.gradable}` : ""}</span>`
      : st === "live" ? `<span class="pill live">지금 진행 중</span>`
        : st === "open" ? `<span class="pill open">풀 수 있음</span>`
          : `<span class="pill shut">닫힘</span>`;
    return `<button class="quiz" type="button" data-q="${esc(q.id)}">
      <span class="wk">${esc(q.week)}주차</span>
      <span class="nm">${esc(q.title)}
        <span class="sub">${q.questions.length}문항${mine ? " · 다시 보기" : ""}</span></span>
      ${pill}
    </button>`;
  }).join("");

  renderIntro();
  renderTasks();
  renderFilms();

  if (state.isProfessor) renderProf();
}

$("quiz-list").addEventListener("click", (e) => {
  const b = e.target.closest("[data-q]");
  if (b) openSolve(b.dataset.q);
});

/* ── 문제 풀기 ────────────────────────────── */
function openSolve(id) {
  const q = state.quizzes.find((x) => x.id === id);
  if (!q) return;
  state.solving = q;
  state.view = "solve";
  $("room").hidden = true;
  $("gate").hidden = true;
  $("solve").hidden = false;
  $("solve-week").textContent = `${q.week}주차`;
  $("solve-title").textContent = q.title;
  $("solve-sub").textContent = q.desc || `${q.questions.length}문항`;
  $("solve-error").hidden = true;

  const mine = state.mine[id];
  const locked = Boolean(mine) || q.state !== "open";

  $("solve-form").innerHTML = q.questions.map((qq, i) => {
    const picked = mine ? mine.picks[i] : null;
    if (qq.type === "text") {
      return `<div class="q">
        <p class="q-no">문항 ${i + 1}</p>
        <p class="q-text">${esc(qq.text)}</p>
        <textarea name="q${i}" maxlength="600" ${locked ? "disabled" : ""}
          placeholder="답을 적어 주세요">${esc(picked ?? "")}</textarea>
      </div>`;
    }
    const opts = qq.options.map((o, k) => {
      const on = String(picked) === String(k);
      const mark = locked && Number(qq.answer) === k ? " ✓" : "";
      return `<label class="opt${on ? " picked" : ""}">
        <input type="radio" name="q${i}" value="${k}" ${on ? "checked" : ""} ${locked ? "disabled" : ""}>
        <span>${esc(o)}${mark}</span></label>`;
    }).join("");
    return `<div class="q">
      <p class="q-no">문항 ${i + 1}</p>
      <p class="q-text">${esc(qq.text)}</p>
      ${opts}
    </div>`;
  }).join("");

  $("solve-send").hidden = locked;
  const done = $("solved");
  if (mine) {
    done.hidden = false;
    done.innerHTML = mine.gradable
      ? `<h3>제출했습니다</h3>
         <p class="score">${mine.right} / ${mine.gradable}</p>
         <p>객관식만 자동으로 셈했습니다. 서술형은 교수님이 보십니다.</p>`
      : `<h3>제출했습니다</h3><p>교수님이 확인하십니다.</p>`;
  } else if (q.state !== "open") {
    done.hidden = false;
    done.innerHTML = `<h3>닫힌 문제입니다</h3><p>제출 기간이 지났습니다.</p>`;
  } else {
    done.hidden = true;
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

$("solve-back").addEventListener("click", () => {
  state.view = "room";
  state.solving = null;
  render();
});

$("solve-form").addEventListener("change", (e) => {
  if (e.target.type !== "radio") return;
  const box = e.target.closest(".q");
  box.querySelectorAll(".opt").forEach((o) => o.classList.remove("picked"));
  e.target.closest(".opt").classList.add("picked");
});

$("solve-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = state.solving;
  if (!q || !state.uid) return;

  const picks = q.questions.map((qq, i) => {
    const el = $("solve-form").elements[`q${i}`];
    if (qq.type === "text") return String(el.value || "").trim().slice(0, 600);
    const on = [...($("solve-form").querySelectorAll(`input[name="q${i}"]`))].find((x) => x.checked);
    return on ? Number(on.value) : null;
  });

  const blank = picks.findIndex((p, i) => (q.questions[i].type === "text" ? !p : p === null));
  if (blank >= 0) {
    const err = $("solve-error");
    err.textContent = `${blank + 1}번 문항이 비어 있습니다.`;
    err.hidden = false;
    return;
  }

  // 이 기기에서 다른 학번으로 낸 적이 있으면 짚고 넘어간다. 막지는 않는다.
  const others = seenSids().filter((x) => x !== state.me.sid);
  if (others.length) {
    const go = confirm(
      "이 기기에서 다른 학번으로 제출한 적이 있습니다." + "\n\n"
      + "먼저 쓴 학번: " + others.join(", ") + "\n\n"
      + "대리 제출은 기록에 남아 교수님이 확인하십니다." + "\n"
      + "계속하시겠습니까?");
    if (!go) return;
  }

  const { right, gradable } = grade(q, picks);
  const btn = $("solve-send");
  btn.disabled = true;
  btn.textContent = "보내는 중…";
  try {
    // 문서 이름을 '문제_사람' 으로 고정해 한 사람이 두 번 내지 못하게 한다.
    await setDoc(doc(db, ANSWERS, `${q.id}_${state.uid}`), {
      quizId: q.id, uid: state.uid,
      name: state.me.name, sid: state.me.sid,
      picks, right, gradable,
      submittedAt: serverTimestamp(),
    });
    noteSid(state.me.sid);
    writeLog({ kind: "submit", quizId: q.id, name: state.me.name, sid: state.me.sid,
               otherSids: others.slice(0, 5) });
    toast("제출했습니다");
    openSolve(q.id);
  } catch (err) {
    const e2 = $("solve-error");
    e2.textContent = "보내지 못했습니다. 연결을 확인하고 다시 눌러 주세요.";
    e2.hidden = false;
  }
  btn.disabled = false;
  btn.textContent = "제출하기";
});

/* ── 교수 화면 ────────────────────────────── */
function renderProf() {
  if (!state.isProfessor) return;
  installStudentInbox();
  const host = $("prof-body");
  if (state.making) return;                     // 만드는 중이면 건드리지 않는다
  if (state.view === "student-sites") { renderStudentSites(); return; }
  if (state.view === "student-inbox") { renderStudentInbox(); return; }
  if (state.view === "log") { renderLog(); return; }

  host.innerHTML = state.quizzes.map((q) => {
    const rows = state.all.filter((a) => a.quizId === q.id);
    const st = statusOf(q);
    const pill = st === "live" ? `<span class="pill live">진행 중</span>`
      : st === "open" ? `<span class="pill open">열림</span>`
        : `<span class="pill shut">닫힘</span>`;

    const tally = q.questions.map((qq, i) => {
      if (qq.type !== "choice") {
        const said = rows.filter((r) => String(r.picks[i] || "").trim()).length;
        return `<p class="count">문항 ${i + 1} (서술형) · <b>${said}</b>명 답함</p>`;
      }
      const total = rows.length || 1;
      const bars = qq.options.map((o, k) => {
        const n = rows.filter((r) => Number(r.picks[i]) === k).length;
        const pct = Math.round((n / total) * 100);
        return `<div class="tally-row${Number(qq.answer) === k ? " right" : ""}">
          <span class="lab">${"①②③④⑤"[k] || k + 1}</span>
          <span class="bar"><i style="width:${pct}%"></i></span>
          <span class="n">${n}명 ${pct}%</span></div>`;
      }).join("");
      return `<p class="count">문항 ${i + 1} · ${esc(qq.text.slice(0, 40))}</p><div class="tally">${bars}</div>`;
    }).join("");

    // 이름표에 지우기를 달아 둔다. 시험 삼아 넣어 본 답이나 장난으로 찍고
    // 나간 것이 통계를 흔들기 때문이다. 답 하나만 지우고 문제는 그대로 둔다.
    const names = rows.map((r) => `<span class="name-chip">${esc(r.name)} ${esc(r.sid)}<button
      class="chip-del" type="button" data-act="adel" data-aid="${esc(r.id)}"
      title="이 답안 지우기">×</button></span>`).join("");

    return `<div class="pq" data-pq="${esc(q.id)}">
      <div class="pq-head">
        <span class="wk">${esc(q.week)}주차</span>
        <span class="nm">${esc(q.title)}</span>
        ${pill}
        <button class="btn-line" data-act="toggle">${q.state === "open" ? "닫기" : "열기"}</button>
        <button class="btn-line" data-act="mode">${q.mode === "live" ? "실시간" : "상시"}</button>
        <button class="btn-line" data-act="del">삭제</button>
      </div>
      <div class="pq-body">
        <p class="count">제출 <b>${rows.length}</b>명</p>
        ${tally}
        ${names ? `<div class="names">${names}</div>` : ""}
      </div>
    </div>`;
  }).join("") || `<p class="empty">아직 만든 문제가 없습니다.</p>`;
}

$("prof-body").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const id = btn.closest("[data-pq]").dataset.pq;
  const q = state.quizzes.find((x) => x.id === id);
  if (!q) return;
  btn.disabled = true;
  try {
    if (btn.dataset.act === "toggle") {
      await updateDoc(doc(db, QUIZZES, id), { state: q.state === "open" ? "closed" : "open" });
      toast(q.state === "open" ? "닫았습니다" : "열었습니다");
    } else if (btn.dataset.act === "mode") {
      await updateDoc(doc(db, QUIZZES, id), { mode: q.mode === "live" ? "open" : "live" });
      toast(q.mode === "live" ? "상시로 바꿨습니다" : "실시간으로 바꿨습니다");
    } else if (btn.dataset.act === "adel") {
      const r = state.all.find((x) => x.id === btn.dataset.aid);
      if (r && confirm(r.name + " (" + r.sid + ") 학생의 답안을 지웁니다.\n되돌릴 수 없습니다.")) {
        await deleteDoc(doc(db, ANSWERS, btn.dataset.aid));
        toast("지웠습니다");
      }
    } else if (btn.dataset.act === "del") {
      if (confirm(`'${q.title}' 을 지울까요?\n제출된 답안은 남습니다.`)) {
        await deleteDoc(doc(db, QUIZZES, id));
        toast("지웠습니다");
      }
    }
  } catch {
    toast("바꾸지 못했습니다. 규칙을 게시하셨는지 확인해 주세요.", true);
  }
  btn.disabled = false;
});

/* 문제 만들기 */
$("p-new").addEventListener("click", () => {
  state.making = true;
  const host = $("prof-body");
  host.innerHTML = `<div class="maker" id="maker">
    <h3>새 문제</h3>
    <div class="mrow"><label for="m-week">주차</label>
      <input id="m-week" type="number" min="1" max="16" value="1"></div>
    <div class="mrow"><label for="m-title">제목</label>
      <input id="m-title" type="text" maxlength="60" placeholder="경영학의 이해"></div>
    <div class="mrow"><label for="m-mode">방식</label>
      <select id="m-mode">
        <option value="live">실시간 — 열면 학생 화면에 바로 뜸</option>
        <option value="open">상시 — 아무 때나 풀 수 있음</option>
      </select></div>
    <div id="m-qs"></div>
    <div class="maker-acts">
      <button class="btn-line" id="m-add" type="button">＋ 객관식</button>
      <button class="btn-line" id="m-addt" type="button">＋ 서술형</button>
      <button class="btn-go" id="m-save" type="button">저장하고 열기</button>
      <button class="btn-line" id="m-cancel" type="button">취소</button>
    </div>
  </div>`;
  addQ("choice");
  $("m-add").onclick = () => addQ("choice");
  $("m-addt").onclick = () => addQ("text");
  $("m-cancel").onclick = () => { state.making = false; renderProf(); };
  $("m-save").onclick = saveQuiz;
});

function addQ(type) {
  const host = $("m-qs");
  const n = host.children.length;
  const box = document.createElement("div");
  box.className = "mq";
  box.dataset.type = type;
  box.innerHTML = `
    <div class="mq-top">
      <span class="n">문항 ${n + 1} · ${type === "choice" ? "객관식" : "서술형"}</span>
      <button class="mq-del" type="button">지우기</button>
    </div>
    <div class="mrow"><textarea class="q-text-in" maxlength="300" placeholder="문제를 적어 주세요"></textarea></div>
    ${type === "choice" ? `<div class="mopts">${[0, 1, 2, 3].map((k) => `
      <div class="mopt">
        <input type="radio" name="ans-${n}" value="${k}" ${k === 0 ? "checked" : ""}>
        <input type="text" class="opt-in" maxlength="120" placeholder="보기 ${"①②③④"[k]}">
        <span>정답</span>
      </div>`).join("")}</div>` : ""}`;
  box.querySelector(".mq-del").onclick = () => { box.remove(); renumber(); };
  host.appendChild(box);
}

function renumber() {
  [...$("m-qs").children].forEach((box, i) => {
    const type = box.dataset.type;
    box.querySelector(".n").textContent = `문항 ${i + 1} · ${type === "choice" ? "객관식" : "서술형"}`;
    box.querySelectorAll('input[type="radio"]').forEach((r) => { r.name = `ans-${i}`; });
  });
}

async function saveQuiz() {
  const week = Number($("m-week").value) || 1;
  const title = cleanName($("m-title").value) || `${week}주차 퀴즈`;
  const mode = $("m-mode").value;

  const questions = [];
  for (const box of $("m-qs").children) {
    const text = box.querySelector(".q-text-in").value.trim();
    if (!text) { toast("비어 있는 문항이 있습니다", true); return; }
    if (box.dataset.type === "text") {
      questions.push({ type: "text", text });
      continue;
    }
    const options = [...box.querySelectorAll(".opt-in")].map((i) => i.value.trim()).filter(Boolean);
    if (options.length < 2) { toast("보기를 두 개 이상 적어 주세요", true); return; }
    const on = [...box.querySelectorAll('input[type="radio"]')].findIndex((r) => r.checked);
    questions.push({ type: "choice", text, options, answer: Math.max(0, on) });
  }
  if (!questions.length) { toast("문항을 하나 이상 넣어 주세요", true); return; }

  $("m-save").disabled = true;
  try {
    await addDoc(collection(db, QUIZZES), {
      week, title, mode, state: "open", questions,
      createdAt: serverTimestamp(),
    });
    state.making = false;
    toast("만들고 열었습니다");
    renderProf();
  } catch {
    toast("저장하지 못했습니다. 규칙을 게시하셨는지 확인해 주세요.", true);
  }
  $("m-save").disabled = false;
}

/* 그 줄이 무슨 일인지 한마디로.
   예전에는 문제 이름만 적었다. 이제 입장, 영상, 교재까지 남으므로 무엇을 한
   자취인지 먼저 보여야 한다. */
function whatFor(l, q) {
  const which = l.no ? "제" + Number(l.no) + UNIT + " " : "";
  switch (l.kind) {
    case "enter": return "입장";
    case "intro": return "자기소개 냄";
    case "work": return "과제 냄";
    case "film": return which + "영상 봄";
    case "taskfilm": return "과제 설명 영상 봄";
    case "book": return which + "교재 " + (l.how === "pdf" ? "PDF 받음" : "읽음");
    case "deck": return which + "슬라이드 봄";
    case "submit": return q ? q.week + "주차 " + q.title : "문제 냄";
    default: return q ? q.week + "주차 " + q.title : "-";
  }
}

/* 기록 보기 — 교수만 */
function renderLog() {
  const host = $("prof-body");
  const rows = state.logs;
  const bad = suspects(rows);

  const flags = bad.length
    ? `<div class="flags">${bad.map((b) => `
        <div class="flag ${b.level}">
          <span class="fh">${esc(b.head)}</span>
          <span class="fb">${esc(b.body)}</span>
          <span class="ft">${esc(b.tail)}</span>
        </div>`).join("")}</div>`
    : `<p class="count">지금까지 수상한 자취는 없습니다.</p>`;

  const byId = new Map(state.quizzes.map((q) => [q.id, q]));
  const table = rows.length
    ? `<div class="logwrap"><table class="logtable">
        <thead><tr><th>시각</th><th>성명</th><th>학번</th><th>한 일</th><th>IP</th><th>기기</th><th></th></tr></thead>
        <tbody>${rows.slice(0, 300).map((l) => {
          const when = l.t?.toDate ? l.t.toDate().toLocaleString("ko-KR", { hour12: false }) : "…";
          const q = byId.get(l.quizId);
          const odd = (l.otherSids || []).length > 0;
          return `<tr${odd ? ' class="odd"' : ""}>
            <td class="n">${esc(when)}</td>
            <td>${esc(l.name || "")}</td>
            <td class="n">${esc(l.sid || "")}</td>
            <td>${esc(whatFor(l, q))}</td>
            <td class="n">${esc(l.ip || "알 수 없음")}</td>
            <td class="n dim">${esc(String(l.uid || "").slice(0, 8))}</td>
            <td class="n"><button class="log-del" type="button" data-ldel="${esc(l.id)}"
                                  title="이 기록 지우기">×</button></td>
          </tr>`;
        }).join("")}</tbody></table></div>
       <p class="count">모두 <b>${rows.length}</b>건${rows.length > 300 ? " (최근 300건만 표시)" : ""}</p>`
    : `<p class="empty">아직 기록이 없습니다.</p>`;

  host.innerHTML = `
    <div class="logbar">
      <button class="btn-line" id="log-back" type="button">← 문제로</button>
      <button class="btn-line" id="log-csv" type="button">기록 내려받기 (CSV)</button>
    </div>
    <h3 class="block-title" style="margin-top:6px">살펴볼 것</h3>
    ${flags}
    <h3 class="block-title" style="margin-top:26px">전체 기록</h3>
    ${table}`;

  $("log-back").onclick = () => { state.view = "room"; renderProf(); };
  $("log-csv").onclick = () => downloadLog();
  host.querySelectorAll("[data-ldel]").forEach((el) => {
    el.addEventListener("click", () => dropLog(el.dataset.ldel));
  });
}

/* 제출 기록 한 줄 지우기.
 *
 * 이 기록은 대리 제출을 가려내려고 남기는 것이라 함부로 지울 것이 아니다.
 * 그래도 시험 삼아 들어와 남긴 자취나 장난으로 찍고 나간 것이 쌓이면,
 * 정작 봐야 할 것이 그 사이에 묻힌다. 그래서 지우는 길은 두되 한 줄씩만 둔다.
 * 통째로 비우는 단추는 만들지 않는다 — 한 번 잘못 누르면 되돌릴 수 없다.
 */
async function dropLog(id) {
  const r = (state.logs || []).find((x) => x.id === id);
  if (!r) return;
  const who = (r.name || "") + " " + (r.sid || "");
  if (!confirm(who.trim() + " 의 제출 기록 한 줄을 지웁니다.\n되돌릴 수 없습니다.")) return;
  try {
    await deleteDoc(doc(db, LOGS, id));
    toast("지웠습니다");
  } catch (e) {
    toast("지우지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

function downloadLog() {
  if (!state.logs.length) { toast("기록이 없습니다", true); return; }
  const byId = new Map(state.quizzes.map((q) => [q.id, q]));
  const head = ["시각", "성명", "학번", "한 일", "주차", "제목", "IP", "기기",
                "이 기기의 다른 학번", "브라우저"];
  const rows = state.logs.map((l) => {
    const q = byId.get(l.quizId);
    const when = l.t?.toDate ? l.t.toDate().toLocaleString("ko-KR", { hour12: false }) : "";
    return [when, l.name || "", l.sid || "", whatFor(l, q), q?.week ?? "", q?.title ?? "",
            l.ip || "", String(l.uid || "").slice(0, 12),
            (l.otherSids || []).join(" "), l.ua || ""];
  });
  const csv = [head, ...rows]
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${C.name}_제출기록_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(`${rows.length}건 내려받았습니다`);
}

$("p-attend")?.addEventListener("click", openAttend);

$("p-log").addEventListener("click", () => {
  state.view = "log";
  state.making = false;
  renderLog();
});

/* 결과 내려받기 */
$("p-csv").addEventListener("click", () => {
  if (!state.all.length) { toast("아직 제출이 없습니다", true); return; }
  const byId = new Map(state.quizzes.map((q) => [q.id, q]));
  const head = ["주차", "제목", "성명", "학번", "맞은수", "채점문항", "제출시각", "답안"];
  const rows = state.all.map((a) => {
    const q = byId.get(a.quizId);
    const when = a.submittedAt?.toDate ? a.submittedAt.toDate().toLocaleString("ko-KR") : "";
    return [q?.week ?? "", q?.title ?? "", a.name, a.sid, a.right ?? "", a.gradable ?? "", when,
            (a.picks || []).join(" | ")];
  });
  const csv = [head, ...rows]
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${C.name}_퀴즈결과_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(`${rows.length}건 내려받았습니다`);
});

/* 화면에 나오는 이름은 과목 설정을 따라간다.
   경영학원론은 '자기소개', 소비자행동론은 '소비 되돌아보기' 다. */
{
  const b = $("p-intro");
  // 제목을 그대로 붙이면 "소비 되돌아보기 모아보기" 처럼 어색해진다.
  if (b) b.textContent = C.intro.button || (C.intro.title + " 모아보기");
  const h = document.querySelector("#intro .block-title");
  if (h) h.textContent = C.intro.title;
}

/* ── 자기소개 ─────────────────────────────────
   사진 한 장과 소개 글. 학생은 거의 다 휴대폰으로 들어오므로
   사진은 원본 그대로 올리지 않는다. 요즘 폰 사진은 한 장에 5MB 를 넘고,
   강의실 와이파이에 서른 명이 한꺼번에 올리면 그대로 멈춘다.
   브라우저에서 긴 변 1200px 로 줄여 보내면 대개 200KB 안쪽이 된다. */

/* 사진을 줄인다.
   폰 카메라 사진은 1200만 화소가 예사라, 통째로 Image 로 띄우면 기기에 따라
   메모리가 모자라 브라우저가 페이지를 통째로 새로 고쳐 버린다. 그래서
   createImageBitmap 으로 디코딩하면서 바로 줄이는 길을 먼저 쓴다. */
async function shrink(file) {
  // 1) 되도록 이 길로. 디코딩하면서 줄이므로 큰 사진을 통째로 펼치지 않는다.
  if (typeof createImageBitmap === "function") {
    try {
      const probe = await createImageBitmap(file);
      const s = Math.min(1, PHOTO_MAX / Math.max(probe.width, probe.height));
      const w = Math.max(1, Math.round(probe.width * s));
      const h = Math.max(1, Math.round(probe.height * s));
      probe.close?.();
      const bmp = await createImageBitmap(file, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
      const cv = document.createElement("canvas");
      cv.width = w;
      cv.height = h;
      cv.getContext("2d").drawImage(bmp, 0, 0);
      bmp.close?.();
      return await toJpeg(cv);
    } catch { /* 아래 길로 간다 */ }
  }

  // 2) 옛 길. 요즘 브라우저는 EXIF 회전을 알아서 맞춘다.
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error("사진을 읽지 못했습니다"));
      i.src = url;
    });
    const s = Math.min(1, PHOTO_MAX / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * s));
    const h = Math.max(1, Math.round(img.height * s));
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    cv.getContext("2d").drawImage(img, 0, 0, w, h);
    return await toJpeg(cv);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toJpeg(cv) {
  return new Promise((ok, no) => cv.toBlob(
    (b) => (b ? ok(b) : no(new Error("사진을 줄이지 못했습니다"))), "image/jpeg", 0.85));
}

/* 아무리 기다려도 끝나지 않는 일이 있다. 그냥 두면 화면이 조용히 굳는다. */
function within(ms, work, whine) {
  return Promise.race([
    work,
    new Promise((_, no) => setTimeout(() => no(new Error(whine)), ms)),
  ]);
}

/* 자기소개 칸. 과목마다 묻는 것이 다르므로 설정을 보고 그린다.
   경영학원론은 한 칸, 소비자행동론은 세 칸이다. */
const ASKS = C.intro.fields;

function drawFields() {
  const box = $("intro-fields");
  if (!box || box.dataset.done === "1") return;
  box.innerHTML =
    (C.intro.prompt ? `<p class="intro-ask">${esc(C.intro.prompt)}</p>` : "") +
    ASKS.map((f, i) => `
      <label class="intro-label" for="intro-f${i}">${esc(f.label)}</label>
      <textarea id="intro-f${i}" maxlength="${SAY_MAX}" rows="${ASKS.length > 1 ? 3 : 6}"
                placeholder="${esc(f.ph || "")}"></textarea>
      <p class="intro-count"><span id="intro-n${i}">0</span> / ${SAY_MAX}자</p>`).join("");

  ASKS.forEach((f, i) => {
    $("intro-f" + i).addEventListener("input", (e) => {
      $("intro-n" + i).textContent = String(e.target.value.length);
    });
  });
  box.dataset.done = "1";
}

/* 낸 것을 읽고 쓰는 통로. 한 칸짜리든 세 칸짜리든 같은 모양으로 다룬다. */
function readAsks() {
  return ASKS.map((f, i) => $("intro-f" + i).value.trim().slice(0, SAY_MAX));
}
function fillAsks(parts) {
  ASKS.forEach((f, i) => {
    const v = (parts && parts[i]) || "";
    $("intro-f" + i).value = v;
    $("intro-n" + i).textContent = String(v.length);
  });
}
/* 옛 자료는 parts 가 없고 text 한 덩어리만 있다. 그것도 읽을 수 있어야 한다. */
const partsOf = (r) => (Array.isArray(r.parts) && r.parts.length ? r.parts : [r.text || ""]);
function saidHtml(r) {
  const parts = partsOf(r);
  if (ASKS.length === 1) return `<span class="said-one">${esc(parts[0])}</span>`;
  return parts.map((v, i) => `<span class="said-row">
    <b>${esc((ASKS[i] || {}).label || "")}</b><span>${esc(v)}</span></span>`).join("");
}
const saidText = (r) => partsOf(r).join(" / ");

function renderIntro() {
  drawFields();
  const box = $("intro");
  if (!box) return;

  // 교수는 낼 것이 없다. 모아보기로 본다.
  // 과목 설정에서 끈(on: false) 과목은 학생에게도 감춘다. 낸 것은 모아보기에 남는다.
  if (!state.me || state.isProfessor || C.intro.on === false) { box.hidden = true; return; }
  box.hidden = false;

  const got = state.intro;
  const editing = box.dataset.editing === "1";
  $("intro-done").hidden = !got || editing;
  $("intro-form").hidden = Boolean(got) && !editing;

  /* 배너를 쓰는 과목이면, 배너 한 줄로 지금 형편을 알린다.
     낸 것이 있으면 접힌 채로도 냈다는 것이 보여야 한다. */
  const say = $("intro-state");
  if (say) {
    say.textContent = got
      ? "냈습니다 · 눌러서 보거나 고치기"
      : "사진 한 장과 글을 냅니다 · 눌러서 열기";
    box.classList.toggle("done", Boolean(got));
  }

  if (got && !editing) {
    $("intro-photo").src = got.photoUrl || "";
    $("intro-photo").hidden = !got.photoUrl;
    $("intro-text").innerHTML = saidHtml(got);
    const when = got.updatedAt?.toDate ? got.updatedAt.toDate() : null;
    $("intro-when").textContent = when ? when.toLocaleString("ko-KR") + " 에 냈습니다" : "";
  }
}

$("intro-edit").addEventListener("click", () => {
  $("intro").dataset.editing = "1";
  drawFields();
  fillAsks(state.intro ? partsOf(state.intro) : []);
  const pv = $("intro-preview");
  if (state.intro?.photoUrl) {
    pv.src = state.intro.photoUrl;
    pv.hidden = false;
    $("intro-pick-say").hidden = true;
  }
  $("intro-next").hidden = true;
  renderIntro();
  $("intro-form").scrollIntoView({ behavior: "smooth", block: "start" });
});

// 상자를 누르면 앨범이 열린다.
// 카메라로 바로 찍는 길(capture)은 기기마다 탈이 나서 뺐다. 폰 카메라로 찍은
// 사진도 앨범에 남으므로, 앨범 한 길만 두는 편이 학생에게 헷갈리지 않는다.
$("intro-pick").addEventListener("click", () => $("intro-file").click());
$("intro-file").addEventListener("change", (e) => takePhoto(e));

/* 사진을 받는다.
   줄여서 올리는 것이 본래 길이다. 그런데 기기와 사진 형식은 가지가지라
   줄이는 데 실패하는 일이 있다. 그때 손을 놓아 버리면 학생은 아무것도 못 낸다.
   그래서 못 줄이면 원본 그대로라도 올린다. 안 되는 것보다 무거운 편이 낫다. */
async function takePhoto(e) {
  const f = e.target.files?.[0];
  e.target.value = "";                       // 같은 사진을 다시 골라도 반응하도록
  if (!f) return;
  const err = $("intro-error");
  const say = $("intro-pick-say");
  err.hidden = true;

  const fail = (m) => { err.textContent = m; err.hidden = false; };

  // 카메라로 막 찍은 파일은 type 이 비어 오는 기기가 있다. 이름으로도 봐 준다.
  const looksImage = String(f.type || "").startsWith("image/")
    || /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(f.name || "");
  if (!looksImage) return fail("사진 파일만 됩니다. 앨범에서 골라 보세요.");

  if (f.size > PHOTO_RAW_MB * 1024 * 1024) {
    return fail(`사진이 너무 큽니다 (${(f.size / 1024 / 1024).toFixed(1)}MB). ${PHOTO_RAW_MB}MB 아래로 골라 주세요.`);
  }

  const wasSaid = say.innerHTML;
  say.hidden = false;
  say.innerHTML = "<b>사진을 준비하는 중…</b><small>잠시만요</small>";
  $("intro-pick").classList.add("busy");

  let blob = null;
  let type = "image/jpeg";
  try {
    blob = await within(25000, shrink(f), "시간이 지났습니다");
  } catch {
    // 줄이지 못했다. 원본을 그대로 쓴다. 창고 규칙이 5MB 까지 받는다.
    if (f.size <= 5 * 1024 * 1024) {
      blob = f;
      type = String(f.type || "").startsWith("image/") ? f.type : guessType(f.name);
    }
  }

  if (!blob) {
    say.innerHTML = wasSaid;
    $("intro-pick").classList.remove("busy");
    return fail("이 사진은 처리하지 못했습니다. 앨범에서 다른 사진을 골라 보세요.");
  }

  state.pickedPhoto = blob;
  state.pickedType = type;

  const pv = $("intro-preview");
  if (pv.dataset.blob) URL.revokeObjectURL(pv.src);
  pv.src = URL.createObjectURL(blob);
  pv.dataset.blob = "1";
  pv.hidden = false;
  say.hidden = true;
  say.innerHTML = wasSaid;
  $("intro-pick").classList.add("filled");
  $("intro-next").hidden = false;
  $("intro-pick").classList.remove("busy");
  toast(`사진 준비 끝 · ${Math.round(blob.size / 1024)}KB`);
}

/* 파일 이름만 보고 종류를 짐작한다. 창고 규칙이 image/ 로 시작하기를 요구한다. */
function guessType(name) {
  const e = String(name || "").toLowerCase();
  if (e.endsWith(".png")) return "image/png";
  if (e.endsWith(".gif")) return "image/gif";
  if (e.endsWith(".webp")) return "image/webp";
  if (e.endsWith(".heic") || e.endsWith(".heif")) return "image/heic";
  return "image/jpeg";
}

$("intro-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("intro-error");
  const btn = $("intro-send");
  const parts = readAsks();
  const say = parts.join("\n");
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  err.hidden = true;

  if (!state.uid) return fail("아직 연결 중입니다. 잠시 뒤에 다시 눌러 주세요.");
  if (!state.pickedPhoto && !state.intro?.photoUrl) return fail("사진을 한 장 골라 주세요.");
  const thin = parts.findIndex((v) => v.length < 5);
  if (thin >= 0) return fail(`${ASKS[thin].label} — 조금 더 적어 주세요.`);

  btn.disabled = true;
  btn.textContent = "보내는 중…";
  try {
    let url = state.intro?.photoUrl || "";
    let path = state.intro?.photoPath || "";
    if (state.pickedPhoto) {
      path = `${INTROS}/${state.uid}/photo.jpg`;
      const r = storageRef(store, path);
      await uploadBytes(r, state.pickedPhoto,
        { contentType: state.pickedType || "image/jpeg" });
      url = await getDownloadURL(r);
    }

    await setDoc(doc(db, INTROS, state.uid), {
      uid: state.uid,
      name: state.me.name,
      sid: state.me.sid,
      text: say,
      parts,
      photoUrl: url,
      photoPath: path,
      createdAt: state.intro?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    writeLog({ kind: "intro", sid: state.me.sid, name: state.me.name });
    state.pickedPhoto = null;
    state.pickedType = null;
    $("intro-next").hidden = true;
    $("intro").dataset.editing = "";
    toast(C.intro.title + "를 냈습니다");
    renderIntro();
  } catch (ex) {
    // 실패도 남긴다. 성공만 기록하면 학생이 못 냈다고 할 때 짚을 자리가 없다.
    writeLog({ kind: "intro_fail", sid: state.me.sid, name: state.me.name,
               why: String(ex.code || ex.message).slice(0, 120) });
    fail("보내지 못했습니다. 연결을 확인하고 다시 눌러 주세요. (" + (ex.code || ex.message) + ")");
  } finally {
    btn.disabled = false;
    btn.textContent = "제출하기";
  }
});

/* 교수 화면 — 누가 냈는지 훑어보는 곳.
   여기서 한 명을 누르면 발표 화면이 열린다. 수업에서는 이 화면을 강의실
   스크린에 띄워 놓고 학생이 발표하는 동안 그 사진을 크게 보여 준다. */
const PER = 30;                       // 한 판에 서른 줄
/* 발표를 마친 표시.
   예전에는 이 브라우저에만 남겼다. 기기를 바꾸면 사라지고, 강의실 컴퓨터와
   연구실 컴퓨터가 서로 몰랐다. 누가 언제 발표했는지도 남지 않아 학기말에
   참여도를 따질 근거가 없었다. 이제 서버에 둔다. 교수만 읽고 쓴다.
   브라우저에 있던 옛 표시는 처음 들어올 때 한 번 서버로 밀어 올린다. */
const SPOKE = C.id + "-spoken";       // 옛 자리. 옮기고 나면 비운다.
const SPOKEN = C.id + "_spoken";      // 새 자리. 서버.
let stopSpoken = null;
let movedSpoken = false;

function watchSpoken() {
  if (!state.me?.prof) return;        // 학생은 규칙이 막는다. 붙이지 않는다.
  if (stopSpoken) stopSpoken();
  stopSpoken = onSnapshot(collection(db, SPOKEN), (snap) => {
    state.spoken = {};
    snap.docs.forEach((d) => { state.spoken[d.id] = d.data(); });
    moveOldSpoken();
    if (state.view === "intro") renderIntroAll();
  }, () => { /* 아직 없을 수 있다 */ });
}

/* 브라우저에만 있던 옛 표시를 서버로 옮긴다. 한 번만 하면 된다. */
async function moveOldSpoken() {
  if (movedSpoken || !state.me?.prof) return;
  let old = {};
  try { old = JSON.parse(localStorage.getItem(SPOKE)) || {}; } catch { return; }
  const ids = Object.keys(old).filter((id) => !state.spoken[id]);
  if (!ids.length) { movedSpoken = true; return; }
  movedSpoken = true;
  try {
    for (const id of ids) await putSpoken(id, true, true);
    localStorage.removeItem(SPOKE);
    toast(`발표 표시 ${ids.length}개를 서버로 옮겼습니다`);
  } catch { movedSpoken = false; }
}

/* 표시를 켜고 끈다. 켤 때 누가 언제 했는지 함께 남긴다. */
async function putSpoken(id, on, quiet) {
  const r = (state.intros || []).find((x) => x.id === id) || {};
  try {
    if (on) {
      await setDoc(doc(db, SPOKEN, id), {
        sid: r.sid || "", name: r.name || "",
        at: serverTimestamp(), by: state.me?.email || "",
      });
    } else {
      await deleteDoc(doc(db, SPOKEN, id));
    }
  } catch (e) {
    if (!quiet) toast("표시하지 못했습니다 (" + (e.code || e.message) + ")", true);
    throw e;
  }
}

const when = (v) => (v instanceof Date ? v : v && v.toDate ? v.toDate() : null);
const pad = (n) => String(n).padStart(2, "0");
const stamp = (d) => (d
  ? pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes())
  : "");

/* 늘어놓을 줄. 찾기와 정렬까지 마친 것이다.
   발표 화면도 이 순서를 그대로 따라가야 화면과 손이 어긋나지 않는다. */
function introRows() {
  const q = state.introQ.trim().toLowerCase();
  const rows = state.intros.filter((r) => !q
    || String(r.name || "").toLowerCase().includes(q)
    || String(r.sid || "").toLowerCase().includes(q));

  const how = {
    sid: (a, b) => String(a.sid).localeCompare(String(b.sid)),
    name: (a, b) => String(a.name).localeCompare(String(b.name), "ko"),
    new: (a, b) => ((when(b.updatedAt) || 0) - (when(a.updatedAt) || 0)),
  }[state.introSort];
  return rows.sort(how);
}

/* 같은 학번이 둘 이상이면 알려 준다. 폰을 바꾸거나 브라우저 기록이 지워지면
   같은 학생이 두 번 낼 수 있다. 발표 때 헷갈리기 전에 눈에 띄게 해 둔다. */
function sidCount() {
  const seen = new Map();
  state.intros.forEach((r) => seen.set(r.sid, (seen.get(r.sid) || 0) + 1));
  return seen;
}

function renderIntroAll() {
  const body = $("prof-body");
  const all = introRows();
  const dup = sidCount();
  const done = all.filter((r) => state.spoken[r.id]).length;

  const pages = Math.max(1, Math.ceil(all.length / PER));
  if (state.introPage >= pages) state.introPage = pages - 1;
  const from = state.introPage * PER;
  const page = all.slice(from, from + PER);

  const bar = '<div class="lst-bar">'
    + '<p class="lst-count"><b>' + state.intros.length + '명</b>이 냈습니다'
    + (done ? ' · 발표 마침 <b>' + done + '</b>' : "")
    + (state.introQ ? ' · 찾은 것 <b>' + all.length + '</b>' : "")
    + '</p><div class="lst-tools">'
    + '<input class="lst-find" id="lst-find" type="search" placeholder="성명 · 학번 찾기" value="'
    + esc(state.introQ) + '">'
    + '<select class="lst-sort" id="lst-sort">'
    + '<option value="sid"' + (state.introSort === "sid" ? " selected" : "") + '>학번 순</option>'
    + '<option value="name"' + (state.introSort === "name" ? " selected" : "") + '>이름 순</option>'
    + '<option value="new"' + (state.introSort === "new" ? " selected" : "") + '>늦게 낸 순</option>'
    + '</select>'
    + '<button class="btn-go" id="show-start" type="button">발표 화면</button>'
    + '<button class="btn-line" id="lst-csv" type="button">CSV</button>'
    + '</div></div>';

  let list;
  if (!all.length) {
    list = '<p class="empty">' + (state.introQ ? "찾는 학생이 없습니다." : "아직 낸 학생이 없습니다.") + '</p>';
  } else {
    list = '<ul class="lst">' + page.map((r, k) => {
      const i = from + k;
      const made = when(r.createdAt) || when(r.updatedAt);
      const fixed = when(r.updatedAt);
      const edited = made && fixed && fixed - made > 60000;
      const tags = (dup.get(r.sid) > 1 ? '<span class="tag warn">학번 중복</span>' : "")
        + (edited ? '<span class="tag">고침</span>' : "")
        + (state.spoken[r.id] ? '<span class="tag ok">발표함</span>' : "");
      return '<li class="lst-row' + (state.spoken[r.id] ? " spoke" : "") + '">'
        + '<span class="lst-no">' + (i + 1) + '</span>'
        + '<button class="lst-open" type="button" data-i="' + i + '" title="발표 화면으로 띄웁니다">'
        + (r.photoUrl
            ? '<img src="' + esc(r.photoUrl) + '" alt="" loading="lazy">'
            : '<span class="lst-nophoto">사진<br>없음</span>')
        + '<span class="lst-body"><span class="lst-who"><b>' + esc(r.name) + '</b>'
        + '<span class="lst-sid">' + esc(r.sid) + '</span>' + tags + '</span>'
        + '<span class="lst-text">' + esc(saidText(r)) + '</span></span>'
        + '<span class="lst-when">' + stamp(made) + '</span>'
        + '</button>'
        + '<span class="lst-acts">'
        + '<button class="lst-mark" type="button" data-mark="' + esc(r.id) + '" title="발표 마침으로 표시">'
        + (state.spoken[r.id] ? "\u21ba" : "\u2713") + '</button>'
        + '<button class="lst-del" type="button" data-del="' + esc(r.id) + '" title="지우기">\u00d7</button>'
        + '</span></li>';
    }).join("") + '</ul>';

    if (pages > 1) {
      list += '<div class="pager">'
        + '<button class="btn-line" id="pg-prev" type="button"' + (state.introPage === 0 ? " disabled" : "") + '>\u2190 앞</button>'
        + '<span>' + (state.introPage + 1) + ' / ' + pages + ' 판 · '
        + (from + 1) + '\u2013' + Math.min(from + PER, all.length) + '번</span>'
        + '<button class="btn-line" id="pg-next" type="button"' + (state.introPage >= pages - 1 ? " disabled" : "") + '>뒤 \u2192</button>'
        + '</div>';
    }
  }

  body.innerHTML = bar + list;

  const find = $("lst-find");
  if (find) {
    find.addEventListener("input", (e) => {
      state.introQ = e.target.value;
      state.introPage = 0;
      renderIntroAll();
      const f2 = $("lst-find");
      f2.focus();
      f2.setSelectionRange(f2.value.length, f2.value.length);
    });
  }

  const sort = $("lst-sort");
  if (sort) {
    sort.addEventListener("change", (e) => {
      state.introSort = e.target.value;
      state.introPage = 0;
      renderIntroAll();
    });
  }

  const go = $("show-start");
  if (go) go.addEventListener("click", () => openShow(0));

  const csv = $("lst-csv");
  if (csv) csv.addEventListener("click", introCsv);

  const turn = (d) => {
    state.introPage += d;
    renderIntroAll();
    $("prof-body").scrollIntoView({ block: "start" });
  };
  const prev = $("pg-prev");
  if (prev) prev.addEventListener("click", () => turn(-1));
  const next = $("pg-next");
  if (next) next.addEventListener("click", () => turn(1));

  body.querySelectorAll("[data-i]").forEach((el) => {
    el.addEventListener("click", () => openShow(Number(el.dataset.i)));
  });
  body.querySelectorAll("[data-mark]").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.dataset.mark;
      putSpoken(id, !state.spoken[id]).catch(() => {});
    });
  });
  body.querySelectorAll("[data-del]").forEach((el) => {
    el.addEventListener("click", () => dropIntro(el.dataset.del));
  });
}

/* ── 명단 올리기 (교수) ───────────────────────
   엑셀을 브라우저가 읽어 서버에 올린다. 학생 개인정보를 저장소에 두지 않으려는 것이다.
   이름·학번은 명단 칸에, 전화번호는 교수만 읽는 칸에 따로 넣는다. */
let sheetJs = null;
async function loadSheet() {
  if (sheetJs) return sheetJs;
  await new Promise((ok, no) => {
    const el = document.createElement("script");
    el.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
    el.onload = ok;
    el.onerror = () => no(new Error("엑셀 읽는 도구를 불러오지 못했습니다"));
    document.head.appendChild(el);
  });
  sheetJs = window.XLSX;
  return sheetJs;
}

/* 열 이름이 조금씩 다르다. 뜻이 같은 것을 찾아 준다. */
function pickCol(row, words) {
  const keys = Object.keys(row);
  for (const w of words) {
    const k = keys.find((x) => String(x).replace(/\s/g, "").includes(w));
    if (k) return k;
  }
  return null;
}

async function uploadRoster(file) {
  const XLSX = await loadSheet();
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
  if (!rows.length) throw new Error("빈 표입니다");

  const kName = pickCol(rows[0], ["이름", "성명"]);
  const kSid = pickCol(rows[0], ["학번"]);
  const kTel = pickCol(rows[0], ["휴대", "전화", "연락"]);
  if (!kName || !kSid) throw new Error("'이름' 과 '학번' 열을 찾지 못했습니다");

  const list = rows
    .map((r) => ({
      name: String(r[kName] || "").trim(),
      sid: String(r[kSid] || "").trim(),
      tel: kTel ? String(r[kTel] || "").trim() : "",
    }))
    .filter((r) => r.name && r.sid);
  if (!list.length) throw new Error("읽을 수 있는 줄이 없습니다");

  // 수강 정정 기간에는 명단이 자주 바뀐다. 무엇이 달라졌는지 말해 주고,
  // 빠진 사람은 물어본 뒤에 지운다. 말없이 지우면 이미 낸 것과 어긋난다.
  const had = new Set(state.roster.map((r) => String(r.sid)));
  const now = new Set(list.map((r) => r.sid));
  const added = list.filter((r) => !had.has(r.sid));
  const gone = state.roster.filter((r) => !now.has(String(r.sid)));

  for (const r of list) {
    await setDoc(doc(db, ROSTER, r.sid), { name: r.name, at: serverTimestamp() });
    if (r.tel) {
      await setDoc(doc(db, PHONE, r.sid), { name: r.name, tel: r.tel, at: serverTimestamp() });
    }
  }

  let removed = 0;
  if (gone.length) {
    const who = gone.map((r) => `${r.name} (${r.sid})`).join("\n");
    if (confirm(`새 명단에 없는 ${gone.length}명을 명단에서 뺄까요?\n\n${who}\n\n`
              + "뺀 사람이 이미 낸 것은 지워지지 않습니다. 문패로 들어오지 못하게만 됩니다.")) {
      for (const r of gone) {
        await deleteDoc(doc(db, ROSTER, String(r.sid)));
        try { await deleteDoc(doc(db, PHONE, String(r.sid))); } catch { /* 없을 수 있다 */ }
        removed++;
      }
    }
  }
  return { total: list.length, added: added.length, removed };
}

$("p-roster-up")?.addEventListener("click", () => $("roster-file").click());
$("roster-file")?.addEventListener("change", async (e) => {
  const f = e.target.files?.[0];
  e.target.value = "";
  if (!f) return;
  toast("명단을 읽는 중…");
  try {
    const r = await uploadRoster(f);
    const bits = [`${r.total}명`];
    if (r.added) bits.push(`새로 ${r.added}명`);
    if (r.removed) bits.push(`뺀 사람 ${r.removed}명`);
    toast(bits.join(" · ") + " 올렸습니다");
  } catch (ex) {
    toast("올리지 못했습니다 — " + (ex.message || ex.code), true);
  }
});

/* 명단과 대조해 아직 안 낸 사람을 짚어 준다. 낸 사람만 세면 누가 빠졌는지 모른다. */
/* 무언가 낸 사람을 모두 모은다.
 *
 * 정식 수강생 명단은 수강 정정이 끝나야 나오는데, 그때까지 한 달이 걸리기도
 * 한다. 그동안 명단 없이 굴리면 학생이 이름을 매번 손으로 넣어야 하고 오타가
 * 쌓인다. 그래서 이미 낸 사람들로 명단을 채워 두고, 정식 명단이 나오면
 * 그것으로 갈아 끼운다.
 *
 * 자기소개만 보지 않는다. 과제나 퀴즈만 낸 사람도 있기 때문이다.
 * 같은 학번이 여러 번 나오면 이름이 가장 최근인 것을 따른다.
 */
function everyoneWhoSubmitted() {
  const seen = new Map();
  const add = (name, sid) => {
    const key = cleanSid(String(sid || ""));
    const who = cleanName(String(name || ""));
    if (key.length < 4 || who.length < 2) return;
    seen.set(key, who);          // 나중 것이 이긴다
  };
  (state.intros || []).forEach((r) => add(r.name, r.sid));
  (state.allWorks || []).forEach((r) => add(r.name, r.sid));   // 낸 과제 전체
  (state.all || []).forEach((r) => add(r.name, r.sid));        // 퀴즈 답안 전체
  return [...seen].map(([sid, name]) => ({ sid, name }));
}

async function rosterFromSubmissions() {
  const found = everyoneWhoSubmitted();
  if (!found.length) {
    toast("아직 아무도 내지 않았습니다.", true);
    return;
  }
  const had = new Set(state.roster.map((r) => String(r.sid)));
  const fresh = found.filter((r) => !had.has(r.sid));
  if (!fresh.length) {
    toast("낸 사람이 모두 이미 명단에 있습니다.");
    return;
  }
  const ask = fresh.slice(0, 8).map((r) => `${r.name} ${r.sid}`).join("\n");
  const more = fresh.length > 8 ? `\n… 그 밖 ${fresh.length - 8}명` : "";
  if (!confirm(`낸 사람 ${fresh.length}명을 명단에 넣습니다.\n\n${ask}${more}`)) return;

  try {
    // 이미 명단에 있는 사람은 건드리지 않는다. 엑셀로 올린 이름이
    // 손으로 넣은 이름보다 정확할 수 있기 때문이다.
    await Promise.all(fresh.map((r) =>
      setDoc(doc(db, ROSTER, r.sid), { name: r.name, sid: r.sid, from: "제출" },
             { merge: true })));
    toast(`${fresh.length}명을 명단에 넣었습니다.`);
  } catch (e) {
    toast("넣지 못했습니다. " + (e?.code || ""), true);
  }
}

/* ── 임시 출석부 ──────────────────────────────────
   경영학원론만 쓴다. 이 과목 학생은 아직 학교 전산의 정식 학번이 없어
   전산 출석을 못 잡는다. 그래서 교수가 부르며 찍고 그 화면을 캡처해 교학과로
   넘긴다. 다른 과목은 전산으로 하므로 단추를 두지 않는다.

   찍지 않은 칸은 결석으로 보지 않는다. 나중에 명단에 들어온 학생의 지난
   날짜까지 결석이 되어 버리기 때문이다. 결석은 교수가 직접 찍은 것만이다. */
const ATTEND = C.id + "_attend";
let stopAttend = null;

function watchAttend() {
  if (!state.me?.prof) return;
  if (stopAttend) stopAttend();
  stopAttend = onSnapshot(collection(db, ATTEND), (snap) => {
    state.attend = {};
    snap.docs.forEach((d) => { state.attend[d.id] = d.data(); });
    if (state.view === "attend") renderAttend();
  }, () => { /* 아직 없을 수 있다 */ });
}

const 오늘 = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const 요일 = (ymd) => "일월화수목금토"[new Date(ymd + "T00:00").getDay()] || "";

/* 찍은 날들. 아무것도 없으면 오늘만 보여 준다. */
function attendDays() {
  const days = new Set(Object.values(state.attend || {}).map((r) => r.date).filter(Boolean));
  days.add(state.attendDay || 오늘());
  return [...days].sort();
}

async function putAttend(day, sid, name, mark) {
  const id = `${day}_${sid}`;
  try {
    if (mark) {
      await setDoc(doc(db, ATTEND, id), {
        date: day, sid, name, mark,
        at: serverTimestamp(), by: state.me?.email || "",
      });
    } else {
      await deleteDoc(doc(db, ATTEND, id));
    }
  } catch (e) {
    toast("찍지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

/* 명단 전원을 그날 출석으로 채운다. 첫 수업처럼 다 온 날에 쓴다. */
async function fillAttend(day) {
  const 남 = byStudentNo().filter((r) => !state.attend[`${day}_${r.sid}`]);
  if (!남.length) { toast("이미 다 찍혀 있습니다"); return; }
  if (!confirm(`${day} · 아직 안 찍힌 ${남.length}명을 모두 출석으로 채웁니다.`)) return;
  for (const r of 남) await putAttend(day, r.sid, r.name, "출석");
  toast(`${남.length}명을 출석으로 채웠습니다`);
}

/* 명단에 없는 사람이 그날 다녀간 흔적. 새로 온 학생을 놓치지 않으려는 것이다. */
function strangersOn(day) {
  const 명단 = new Set(state.roster.map((r) => String(r.sid)));
  const 본것 = new Map();
  (state.logs || []).forEach((r) => {
    const d = r.t?.toDate ? r.t.toDate() : null;
    if (!d) return;
    const ymd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (ymd === day && r.sid && !명단.has(String(r.sid))) 본것.set(String(r.sid), r.name || "");
  });
  return [...본것].map(([sid, name]) => ({ sid, name }));
}

function openAttend() {
  state.view = "attend";
  state.attendDay = state.attendDay || 오늘();
  renderAttend();
}

/* 출석은 학번순으로 부른다. 교학과에 넘기는 표도 학번순이다. */
const byStudentNo = () =>
  [...state.roster].sort((a, b) => String(a.sid).localeCompare(String(b.sid), "en", { numeric: true }));

function renderAttend() {
  const body = $("prof-body");
  const day = state.attendDay;
  const 명단 = byStudentNo();
  const mark = (sid) => state.attend[`${day}_${sid}`]?.mark || "";
  const 출 = 명단.filter((r) => mark(r.sid) === "출석").length;
  const 결 = 명단.filter((r) => mark(r.sid) === "결석").length;
  const 안 = 명단.length - 출 - 결;
  const days = attendDays();
  const 낯선 = strangersOn(day);

  body.innerHTML = `
    <div class="att-top">
      <label class="att-day">수업 날짜
        <input type="date" id="att-date" value="${esc(day)}"></label>
      <span class="att-sum">출석 <b>${출}</b> · 결석 <b>${결}</b>${안 ? ` · 아직 ${안}` : ""}</span>
      <span class="att-acts">
        <button class="btn-line" id="att-fill" type="button">전원 출석으로</button>
        <button class="btn-go" id="att-sheet" type="button">출석부 보기</button>
      </span>
    </div>
    ${낯선.length ? `<p class="att-new">명단에 없는데 이날 다녀간 사람:
       ${낯선.map((x) => esc(`${x.name}(${x.sid})`)).join(", ")} — 새로 온 학생이면 명단에 넣으세요.</p>` : ""}
    <ul class="att-list">${명단.map((r, i) => {
      const m = mark(r.sid);
      return `<li class="att-row">
        <span class="att-no">${i + 1}</span>
        <span class="att-who"><b>${esc(r.name)}</b><span>${esc(r.sid)}</span></span>
        <span class="att-pick">
          <button class="att-btn${m === "출석" ? " on ok" : ""}" type="button"
                  data-att="${esc(r.sid)}" data-mark="출석">출석</button>
          <button class="att-btn${m === "결석" ? " on no" : ""}" type="button"
                  data-att="${esc(r.sid)}" data-mark="결석">결석</button>
        </span>
      </li>`;
    }).join("")}</ul>
    ${days.length > 1 ? `<p class="att-days">찍은 날: ${days.map((d) =>
        `<button class="att-daygo${d === day ? " on" : ""}" type="button" data-day="${d}">${d.slice(5)}</button>`
      ).join("")}</p>` : ""}`;

  $("att-date").addEventListener("change", (e) => {
    state.attendDay = e.target.value || 오늘();
    renderAttend();
  });
  $("att-fill").addEventListener("click", () => fillAttend(day));
  $("att-sheet").addEventListener("click", openAttendSheet);
  body.querySelectorAll("[data-att]").forEach((el) => {
    el.addEventListener("click", () => {
      const sid = el.dataset.att;
      const 새 = mark(sid) === el.dataset.mark ? "" : el.dataset.mark;   // 같은 것을 다시 누르면 지운다
      const r = state.roster.find((x) => String(x.sid) === sid);
      putAttend(day, sid, r?.name || "", 새);
    });
  });
  body.querySelectorAll("[data-day]").forEach((el) => {
    el.addEventListener("click", () => { state.attendDay = el.dataset.day; renderAttend(); });
  });
}

/* 교학과로 넘길 출석부. 캡처하기 좋게 흰 바탕에 표 하나로 둔다. */
function openAttendSheet() {
  state.view = "sheet";
  const days = attendDays();
  const 명단 = byStudentNo();
  const cell = (sid, d) => (state.attend[`${d}_${sid}`]?.mark || "");
  const 표 = (m) => m === "출석" ? "●" : m === "결석" ? "✕" : "―";

  $("prof-body").innerHTML = `
    <div class="asheet-acts">
      <button class="btn-line" id="asheet-back" type="button">← 출석 부르기</button>
      <button class="btn-go" id="asheet-print" type="button">인쇄 · PDF로 저장</button>
      <span>● 출석 · ✕ 결석 · ― 기록 없음 · A4 세로로 나옵니다</span>
    </div>
    <div class="asheet" id="asheet">
      <div class="asheet-head">
        <h3>${esc(C.name)} 출석부</h3>
        <p>연성대학교 경영학과 · 담당 이현구 · 수강생 ${명단.length}명</p>
        <p class="asheet-when">뽑은 날 ${오늘()}</p>
      </div>
      <table class="asheet-table"><thead><tr>
        <th>번호</th><th>학번</th><th>성명</th>
        ${days.map((d) => `<th>${d.slice(5).replace("-", "/")}<small>${요일(d)}</small></th>`).join("")}
        <th>출석</th><th>결석</th></tr></thead><tbody>
        ${명단.map((r, i) => {
          const ms = days.map((d) => cell(r.sid, d));
          return `<tr><td>${i + 1}</td><td>${esc(r.sid)}</td><td class="nm">${esc(r.name)}</td>
            ${ms.map((m) => `<td class="mk ${m === "출석" ? "ok" : m === "결석" ? "no" : ""}">${표(m)}</td>`).join("")}
            <td>${ms.filter((m) => m === "출석").length}</td>
            <td>${ms.filter((m) => m === "결석").length}</td></tr>`;
        }).join("")}
      </tbody><tfoot><tr><td colspan="3">출석 인원</td>
        ${days.map((d) => `<td>${명단.filter((r) => cell(r.sid, d) === "출석").length}</td>`).join("")}
        <td colspan="2"></td></tr></tfoot></table>
    </div>`;
  $("asheet-back").addEventListener("click", openAttend);
  $("asheet-print").addEventListener("click", printAttendSheet);
}

/* 출석부 인쇄.
 *
 * 그냥 window.print() 를 부르면 강의실 페이지 전체가 종이에 오른다. 숨기는 것만으로는
 * 부족하다. 숨은 것도 키는 차지하여 뒤에 빈 종이가 따라 나온다.
 *
 * 그래서 출석부를 복사해 따로 만든 그릇에 담아 몸(body) 바로 아래에 놓고,
 * 인쇄하는 동안에만 나머지를 통째로 지운다. 복사본이므로 화면의 것은 그대로 남는다.
 * 인쇄 창에서 대상을 PDF 로 고르면 그대로 파일이 된다.
 */
function printAttendSheet() {
  const sheet = $("asheet");
  if (!sheet) return;

  const holder = document.createElement("div");
  holder.id = "print-holder";
  holder.appendChild(sheet.cloneNode(true));
  document.body.appendChild(holder);
  document.body.classList.add("printing");

  // 인쇄 창을 닫으면 치운다. 그 신호를 못 주는 브라우저를 위해 시간으로도 한 번 더 치운다.
  let cleaned = false;
  const clean = () => {
    if (cleaned) return;
    cleaned = true;
    document.body.classList.remove("printing");
    holder.remove();
    window.removeEventListener("afterprint", clean);
  };
  window.addEventListener("afterprint", clean);
  setTimeout(clean, 60000);

  window.print();
}

/* 명단에서 한 사람 빼기.
 *
 * 이름을 손으로 넣고 들어오는 길을 냈으니, 오타로 두 번 들어온 사람이나
 * 장난으로 넣은 이름이 섞일 수 있다. 그때 지울 데가 있어야 한다.
 *
 * 낸 것까지 지우지는 않는다. 자기소개나 과제는 uid 로 묶여 있어 명단과
 * 별개이고, 명단에서 뺐다고 낸 것을 없애면 되돌릴 수 없다. 명단에서만
 * 빠지므로, 그 사람이 다시 들어오면 '명단 밖'으로 다시 잡힌다.
 */
async function dropFromRoster(sid, name) {
  if (!sid) return;
  if (!confirm(`${name || sid} 님을 명단에서 뺍니다.\n\n낸 자기소개나 과제는 그대로 남습니다.`)) {
    return;
  }
  try {
    await deleteDoc(doc(db, ROSTER, String(sid)));
    try { await deleteDoc(doc(db, PHONE, String(sid))); } catch { /* 없을 수 있다 */ }
    toast(`${name || sid} 님을 명단에서 뺐습니다.`);
  } catch (e) {
    toast("빼지 못했습니다. " + (e?.code || ""), true);
  }
}

function renderRoster() {
  const body = $("prof-body");
  const found = everyoneWhoSubmitted();
  const outside = found.filter((r) => !state.roster.some((x) => String(x.sid) === r.sid));

  if (!state.roster.length) {
    body.innerHTML = `<p class="empty">명단이 아직 없습니다.
      위 <b>명단 올리기</b> 로 엑셀을 올리거나, 아래 단추로 지금까지 낸 사람을 넣으세요.</p>
      <p style="text-align:center;margin-top:14px">
        <button class="btn-go" id="ros-from-sub" type="button">낸 사람으로 명단 만들기
          ${found.length ? `(${found.length}명)` : ""}</button></p>`;
    $("ros-from-sub")?.addEventListener("click", rosterFromSubmissions);
    return;
  }
  const gave = new Set(state.intros.map((r) => String(r.sid)));
  const done = state.roster.filter((r) => gave.has(String(r.sid)));
  const miss = state.roster.filter((r) => !gave.has(String(r.sid)));

  body.innerHTML = `<div class="lst-bar">
      <p class="lst-count">명단 <b>${state.roster.length}명</b> ·
        ${esc(C.intro.title)} 낸 사람 <b>${done.length}</b> ·
        아직 <b>${miss.length}</b>${outside.length
          ? ` · <b class="warn-txt">명단 밖 ${outside.length}</b>` : ""}</p>
      <div class="lst-tools">
        ${outside.length ? `<button class="btn-line" id="ros-from-sub" type="button">명단 밖 ${outside.length}명 넣기</button>` : ""}
        <button class="btn-line" id="ros-csv" type="button">CSV</button></div>
    </div>
    ${outside.length ? `<p class="ros-note">명단에 없는데 무언가 낸 사람이
      ${outside.length}명 있습니다 — ${esc(outside.slice(0, 5).map((r) => r.name).join(", "))}${
      outside.length > 5 ? " 외" : ""}. 첫 수업에 못 온 학생일 수 있습니다.</p>` : ""}
    <ul class="lst">${state.roster.map((r, i) => {
      const ok = gave.has(String(r.sid));
      return `<li class="lst-row${ok ? " spoke" : ""}">
        <span class="lst-no">${i + 1}</span>
        <span class="lst-open" style="cursor:default">
          <span class="lst-body"><span class="lst-who">
            <b>${esc(r.name)}</b><span class="lst-sid">${esc(r.sid)}</span>
            ${ok ? `<span class="tag ok">냈음</span>` : `<span class="tag warn">아직</span>`}
          </span></span>
          <span class="lst-when">${esc(state.tels?.[r.sid] || "")}</span>
        </span>
        <button class="ros-del" type="button" data-sid="${esc(r.sid)}"
                data-name="${esc(r.name)}" title="명단에서 빼기">×</button>
      </li>`;
    }).join("")}</ul>`;

  $("ros-from-sub")?.addEventListener("click", rosterFromSubmissions);
  body.querySelectorAll(".ros-del").forEach((el) => {
    el.addEventListener("click", () => dropFromRoster(el.dataset.sid, el.dataset.name));
  });
  $("ros-csv")?.addEventListener("click", () => {
    const head = ["번호", "이름", "학번", "전화번호", C.intro.title];
    const rows = state.roster.map((r, i) => [i + 1, r.name, r.sid,
      state.tels?.[r.sid] || "", gave.has(String(r.sid)) ? "O" : ""]);
    const csv = [head, ...rows]
      .map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(","))
      .join("\r\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = C.name + "_명단_" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
    URL.revokeObjectURL(a.href);
  });
}

/* 전화번호는 교수가 명단을 열 때만 읽는다. 늘 켜 두면 굳이 볼 일 없는 자료를 계속 들고 있게 된다. */
async function loadTels() {
  try {
    const snap = await getDocs(collection(db, PHONE));
    state.tels = {};
    snap.docs.forEach((d) => { state.tels[d.id] = d.data().tel || ""; });
  } catch { state.tels = {}; }
}

$("p-roster")?.addEventListener("click", async () => {
  state.view = "roster";
  renderRoster();
  await loadTels();
  renderRoster();
});

$("p-intro").addEventListener("click", () => {
  state.view = "intro";
  renderIntroAll();
});

/* 시험 삼아 넣은 것, 잘못 낸 것을 교수가 치운다.
   장부와 창고 양쪽에서 지운다. 장부만 지우면 사진이 창고에 남아 쌓인다. */
async function dropIntro(id) {
  const r = state.intros.find((x) => x.id === id);
  if (!r) return;
  if (!confirm(r.name + " (" + r.sid + ") 학생이 낸 " + C.intro.title + " 를 지웁니다.\n되돌릴 수 없습니다.")) return;
  try {
    if (r.photoPath) {
      try { await deleteObject(storageRef(store, r.photoPath)); }
      catch { /* 사진이 이미 없어도 장부는 지운다 */ }
    }
    await deleteDoc(doc(db, INTROS, id));
    await deleteDoc(doc(db, SPOKEN, id)).catch(() => {});
    toast("지웠습니다");
  } catch (e) {
    toast("지우지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

/* 낸 과제 하나 지우기.
 *
 * 자기소개에는 있던 것이 과제에는 없었다. 잘못 낸 것이나, 명단에서 뺀 사람이
 * 남긴 것을 치울 데가 없었다.
 *
 * 사진도 함께 지운다. 장부만 지우면 창고에 사진이 남아 자리를 먹는데 아무도
 * 그것을 다시 찾지 못한다. 점수는 따로 있으므로 그것도 같이 치운다.
 */
function workAttachmentPrefix(uid, taskId) {
  return `work_attachments/${C.id}/${uid}/${taskId}/`;
}

function workAttachmentRef(work) {
  const path = work.attachment?.path;
  if (typeof path !== "string" || !work.uid || !work.taskId) return null;
  const prefix = workAttachmentPrefix(work.uid, work.taskId);
  return path.startsWith(prefix) && /^[a-f0-9-]{36}$/.test(path.slice(prefix.length))
    ? storageRef(store, path) : null;
}

function workAttachmentButton(work) {
  if (!work || !workAttachmentRef(work)) return "";
  return `<button class="btn-line" type="button" data-work-file="${esc(work.id)}">${esc(work.attachment.name || "첨부 파일")} 다운로드</button>`;
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-work-file]");
  if (!button) return;
  const works = state.isProfessor ? state.allWorks : Object.values(state.works);
  const work = works.find((item) => item.id === button.dataset.workFile);
  const attachment = work && workAttachmentRef(work);
  if (!attachment) return;
  button.disabled = true;
  try {
    const link = document.createElement("a");
    link.href = await getDownloadURL(attachment);
    link.download = work.attachment.name || "attachment";
    document.body.append(link);
    link.click();
    link.remove();
  } catch {
    toast("첨부 파일을 내려받지 못했습니다. 다시 시도해 주세요.", true);
  } finally {
    button.disabled = false;
  }
});

async function dropWork(id) {
  const r = (state.allWorks || []).find((x) => x.id === id);
  if (!r) return;
  if (!confirm(r.name + " (" + r.sid + ") 학생이 낸 과제를 지웁니다.\n되돌릴 수 없습니다.")) return;
  try {
    if (r.photoPath) {
      try { await deleteObject(storageRef(store, r.photoPath)); }
      catch { /* 사진이 이미 없어도 장부는 지운다 */ }
    }
    await deleteDoc(doc(db, WORKS, id));
    const attachment = workAttachmentRef(r);
    if (attachment) await deleteObject(attachment).catch(() => {});
    try { await deleteDoc(doc(db, SCORES, id)); } catch { /* 점수가 없을 수 있다 */ }
    toast("지웠습니다");
  } catch (e) {
    toast("지우지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

/* 소개 글까지 통째로 내려받는다. 사진은 주소만 담는다. */
function introCsv() {
  const rows = introRows();
  if (!rows.length) { toast("내려받을 것이 없습니다", true); return; }
  const head = ["번호", "성명", "학번", "제출", "수정", "발표함", "발표 시각"]
    .concat(ASKS.map((f) => f.label)).concat(["사진 주소"]);
  const body = rows.map((r, i) => [
    i + 1, r.name, r.sid,
    (when(r.createdAt) || "") && when(r.createdAt).toLocaleString("ko-KR"),
    (when(r.updatedAt) || "") && when(r.updatedAt).toLocaleString("ko-KR"),
    state.spoken[r.id] ? "O" : "",
    when(state.spoken[r.id]?.at) ? when(state.spoken[r.id].at).toLocaleString("ko-KR") : "",
  ].concat(ASKS.map((f, k) => partsOf(r)[k] || "")).concat([r.photoUrl || ""]));
  const csv = [head, ...body]
    .map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(","))
    .join("\r\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = C.name + "_" + C.intro.title + "_" + new Date().toISOString().slice(0, 10) + ".csv";
  a.click();
  URL.revokeObjectURL(a.href);
  toast(rows.length + "명 내려받았습니다");
}


/* ── 강의 영상 ────────────────────────────────
   한 줄에 한 편. 썸네일에 제목이 들어 있고, 교수에게는 오른쪽에 공개 스위치가 붙는다.
   학생에게는 공개된 것만 보인다. */
/* 강의 단위. 경영학원론은 "강", 소비자행동론은 교재를 따라 "장" 이다. */
const UNIT = C.unit || "강";
const filmId = (i) => String(i + 1).padStart(2, "0");
const filmOpen = (i) => state.films[filmId(i)]?.open !== false;
// 교재는 반대로, 켜 준 장만 보인다.
const bookOpen = (i) => state.book[filmId(i)]?.open === true;
const deckOpen = (i) => state.deck[filmId(i)]?.open === true;

function renderFilms() {
  const box = $("films");
  if (!box || !state.me) return;

  const prof = state.isProfessor;
  const seen = FILMS.map((f, i) => ({ ...f, i })).filter((f) => prof || filmOpen(f.i));
  const shown = FILMS.filter((f, i) => filmOpen(i)).length;

  box.hidden = seen.length === 0;
  $("films-tools").hidden = !prof;
  $("films-sub").textContent = prof
    ? `모두 ${FILMS.length}${UNIT} · 학생에게 보이는 것 ${shown}${UNIT}`
    : (FILMS.every((f) => !f.v)
      ? `모두 ${seen.length}${UNIT} · 영상은 준비 중입니다`
      : `모두 ${seen.length}${UNIT} · 눌러서 유튜브에서 보기`);

  $("film-list").innerHTML = seen.map((f) => {
    const no = filmId(f.i);
    const on = filmOpen(f.i);
    // 아직 주소가 없는 강은 눌리지 않게 둔다. 목록에는 보이되 헛걸음을 만들지 않는다.
    const ready = Boolean(f.v);
    const head = ready
      ? `<a class="film-go" href="https://youtu.be/${esc(f.v)}" target="_blank" rel="noopener noreferrer"
           aria-label="제${f.i + 1}${UNIT} ${esc(f.t)} 유튜브에서 보기">`
      : `<span class="film-go" aria-label="제${f.i + 1}${UNIT} ${esc(f.t)} 준비 중">`;
    return `<li class="film${prof && !on ? " off" : ""}${ready ? "" : " soon"}" data-no="${no}">
      ${head}
        <span class="film-shot">
          <img src="thumbs/${no}.jpg" alt="" loading="${f.i < 4 ? "eager" : "lazy"}"
               width="800" height="450">
          ${ready ? `<span class="film-play" aria-hidden="true">▶</span>`
                  : `<span class="film-soon">준비 중</span>`}
        </span>
        <span class="film-copy">
          <span class="film-no">제${f.i + 1}${UNIT}</span>
          <span class="film-title">${esc(f.t)}</span>
        </span>
      ${ready ? "</a>" : "</span>"}
      ${bookOpen(f.i) || deckOpen(f.i) ? `<span class="film-book">
        ${deckOpen(f.i) ? `<button class="btn-book lime" type="button" data-deck="${no}">슬라이드</button>` : ""}
        ${bookOpen(f.i) ? `<button class="btn-book" type="button" data-book="${no}">교재 읽기</button>
        <button class="btn-book ghost" type="button" data-bookpdf="${no}">PDF 받기</button>` : ""}
      </span>` : ""}
      ${prof ? `<span class="film-acts">
        <button class="film-eye${on ? " on" : ""}" type="button" data-film="${no}"
                aria-pressed="${on}" title="${on ? "영상이 학생에게 보입니다" : "영상이 학생에게 감춰져 있습니다"}">
          영상 ${on ? "공개" : "비공개"}
        </button>
        <button class="film-eye${bookOpen(f.i) ? " on" : ""}" type="button" data-bookeye="${no}"
                aria-pressed="${bookOpen(f.i)}"
                title="${bookOpen(f.i) ? "교재가 학생에게 보입니다" : "교재가 학생에게 감춰져 있습니다"}">
          교재 ${bookOpen(f.i) ? "공개" : "비공개"}
        </button>
        <button class="film-eye${deckOpen(f.i) ? " on" : ""}" type="button" data-deckeye="${no}"
                aria-pressed="${deckOpen(f.i)}"
                title="${deckOpen(f.i) ? "슬라이드가 학생에게 보입니다" : "슬라이드가 학생에게 감춰져 있습니다"}">
          슬라이드 ${deckOpen(f.i) ? "공개" : "비공개"}
        </button>
      </span>` : ""}
    </li>`;
  }).join("");

  $("film-list").querySelectorAll("a.film-go").forEach((el) => {
    el.addEventListener("click", () => {
      const no = el.closest("[data-no]")?.dataset.no;
      if (no && state.me && !state.me.prof) {
        writeLog({ kind: "film", no, name: state.me.name, sid: state.me.sid });
      }
    });
  });

  $("film-list").querySelectorAll("[data-book]").forEach((el) => {
    el.addEventListener("click", () => openBook(el.dataset.book, "html"));
  });
  $("film-list").querySelectorAll("[data-bookpdf]").forEach((el) => {
    el.addEventListener("click", () => openBook(el.dataset.bookpdf, "pdf"));
  });
  $("film-list").querySelectorAll("[data-deck]").forEach((el) => {
    el.addEventListener("click", () => openDeck(el.dataset.deck));
  });

  if (!prof) return;
  $("film-list").querySelectorAll("[data-film]").forEach((el) => {
    el.addEventListener("click", () => flipFilm(el.dataset.film));
  });
  $("film-list").querySelectorAll("[data-bookeye]").forEach((el) => {
    el.addEventListener("click", () => flipBook(el.dataset.bookeye));
  });
  $("film-list").querySelectorAll("[data-deckeye]").forEach((el) => {
    el.addEventListener("click", () => flipDeck(el.dataset.deckeye));
  });
}

/* 저장소에서 파일 주소를 받아 온다.

   먼저 과목 칸(textbook/cb/02.html)을 보고, 거기 없으면 옛 자리(textbook/02.html)를
   한 번 더 본다. 소비자행동론 교재가 아직 옛 자리에 있어서다. 그쪽을 옥기고 나면
   이 두 줄은 지우면 된다. 다른 과목은 옥길 것이 없으므로 옥 자리를 보지 않는다. */
async function grab(dir, oldDir, file) {
  try {
    return await getDownloadURL(storageRef(store, dir + "/" + file));
  } catch (e) {
    if (!OLD_DIR || (e && e.code) !== "storage/object-not-found") throw e;
    return await getDownloadURL(storageRef(store, oldDir + "/" + file));
  }
}

/* 교재 한 장을 새 창에 연다.

   교재는 저장소(Storage)에 둔다. 깃 저장소가 공개라 거기 두면 주소만 알면
   누구나 읽는다. 저장소는 규칙이 로그인을 요구하므로 문패를 지난 사람만
   열 수 있다.

   창은 먼저 열고 주소는 나중에 넣는다. 주소를 받아 온 뒤에 열면 브라우저가
   사용자가 누른 것으로 보지 않아 팝업으로 막는다.
   'noopener' 를 주면 창 손잡이를 돌려주지 않으므로, 받은 뒤 손수 끊는다. */
async function openBook(no, kind) {
  const win = window.open("", "_blank");
  if (win) {
    try { win.opener = null; } catch (e) { /* 브라우저가 막아도 그만이다 */ }
    win.document.write("<title>교재</title><p style='font:16px system-ui;padding:24px'>교재를 여는 중…</p>");
  }
  try {
    const url = await grab(BOOK_DIR, "textbook", no + "." + kind);
    if (!state.me.prof) writeLog({ kind: "book", no, how: kind,
                                   name: state.me.name, sid: state.me.sid });
    if (win) win.location.replace(url); else window.location.href = url;
  } catch (e) {
    if (win) win.close();
    const code = e && e.code;
    toast(code === "storage/object-not-found"
      ? (kind === "pdf" ? "이 장은 PDF 를 아직 올리지 않았습니다" : "아직 올리지 않은 교재입니다")
      : code === "storage/unauthorized"
        ? "권한이 없습니다. Storage 규칙을 게시하셨는지 확인해 주세요."
        : "교재를 열지 못했습니다 (" + (code || e.message) + ")", true);
  }
}

/* 강의 슬라이드를 새 창에 연다.

   슬라이드는 그림 스물아홉 장을 한 파일에 실어 두었다. 따로 두면 주소를
   하나씩 받아 와야 해서 여는 데 한 박자 걸린다. 여는 길은 교재와 같다. */
async function openDeck(no) {
  const win = window.open("", "_blank");
  if (win) {
    try { win.opener = null; } catch (e) { /* 브라우저가 막아도 그만이다 */ }
    win.document.write("<title>강의 슬라이드</title><p style='font:16px system-ui;padding:24px'>슬라이드를 여는 중…</p>");
  }
  try {
    const url = await grab(DECK_DIR, "slides", no + ".html");
    if (!state.me.prof) writeLog({ kind: "deck", no, name: state.me.name, sid: state.me.sid });
    if (win) win.location.replace(url); else window.location.href = url;
  } catch (e) {
    if (win) win.close();
    const code = e && e.code;
    toast(code === "storage/object-not-found"
      ? "아직 올리지 않은 슬라이드입니다"
      : code === "storage/unauthorized"
        ? "권한이 없습니다. Storage 규칙을 게시하셨는지 확인해 주세요."
        : "슬라이드를 열지 못했습니다 (" + (code || e.message) + ")", true);
  }
}

/* 슬라이드 공개 여부. */
async function flipDeck(id) {
  const was = state.deck[id];
  const now = was?.open === true;

  state.deck[id] = { ...(was || {}), open: !now };
  renderFilms();

  try {
    await setDoc(doc(db, DECK_C, id), { open: !now, at: serverTimestamp() });
    toast(now ? "슬라이드를 감췄습니다" : "슬라이드를 공개했습니다");
  } catch (e) {
    if (was === undefined) delete state.deck[id]; else state.deck[id] = was;
    renderFilms();
    toast("바꾸지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

/* 교재 공개 여부. 영상과 같은 방식으로, 누르는 순간 화면부터 바꾼다. */
async function flipBook(id) {
  const was = state.book[id];
  const now = was?.open === true;

  state.book[id] = { ...(was || {}), open: !now };
  renderFilms();

  try {
    await setDoc(doc(db, BOOK_C, id), { open: !now, at: serverTimestamp() });
    toast(now ? "교재를 감췄습니다" : "교재를 공개했습니다");
  } catch (e) {
    if (was === undefined) delete state.book[id]; else state.book[id] = was;
    renderFilms();
    toast("바꾸지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

/* 누르는 순간 화면부터 바꾼다.
   서버에 다녀오기를 기다리면 강의실 회선에서 반 박자씩 늦게 반응해,
   눌린 것인지 아닌지 알 수 없어 두 번 세 번 누르게 된다.
   먼저 바꿔 보여 주고, 서버가 거절하면 되돌린다. */
async function flipFilm(id) {
  const was = state.films[id];
  const now = was?.open !== false;

  state.films[id] = { ...(was || {}), open: !now };
  renderFilms();

  try {
    await setDoc(doc(db, FILMS_C, id), { open: !now, at: serverTimestamp() });
    toast(now ? "학생에게 감췄습니다" : "학생에게 공개했습니다");
  } catch (e) {
    if (was === undefined) delete state.films[id]; else state.films[id] = was;
    renderFilms();
    toast("바꾸지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

async function flipAll(open) {
  const word = open ? "모두 공개" : "모두 비공개";
  if (!confirm(`${FILMS.length}강을 ${word}로 바꿉니다.`)) return;

  const was = { ...state.films };
  FILMS.forEach((f, i) => { state.films[filmId(i)] = { open }; });
  renderFilms();

  try {
    for (let i = 0; i < FILMS.length; i++) {
      await setDoc(doc(db, FILMS_C, filmId(i)), { open, at: serverTimestamp() });
    }
    toast(word + "로 바꿨습니다");
  } catch (e) {
    state.films = was;
    renderFilms();
    toast("바꾸지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

$("films-all").addEventListener("click", () => flipAll(true));
$("films-none").addEventListener("click", () => flipAll(false));


/* 강의 영상 접기·펼치기.
 *
 * 영상은 한 편당 큰 그림을 쓴다. 열네다섯 편이 줄지어 서면 그 아래의 과제와
 * 교수 화면까지 한참 내려가야 닿는다. 매번 보는 것도 아니니 접어 두고 볼 때만 펜다.
 *
 * 새로 고치면 다시 접힌다. 접힌 것이 이 쪽의 기본 모습이다.
 */
function foldFilms(open) {
  const body = $("films-body");
  const btn = $("films-fold");
  if (!body || !btn) return;
  body.hidden = !open;
  btn.classList.toggle("on", open);
  btn.setAttribute("aria-expanded", String(open));
  const say = btn.querySelector(".films-fold-say");
  if (say) say.textContent = open ? "접기" : "펼치기";
}

$("films-fold").addEventListener("click", () => foldFilms($("films-body").hidden));


/* ── 주간 과제 ────────────────────────────────
   사진 한 장과 글 3,000자. 매주 하나씩 열린다.
   발표까지 쓰므로 교수 화면에서 사진을 화면 가득 띄울 수 있어야 한다. */
const WORK_MAX = 3000;
const dueOf = (t) => (t.due ? new Date(t.due + "T23:59:59") : null);
const isLate = (t, at) => {
  const d = dueOf(t);
  return Boolean(d && at && at > d);
};
/* 며칠 늦었는지. 감점 폭을 정하실 때 쓰신다.
   마감은 그날 밤 23:59:59 이므로, 하루가 꼬박 지나야 '1일' 이다. */
const lateDays = (t, at) => {
  const d = dueOf(t);
  if (!d || !at || at <= d) return 0;
  return Math.max(1, Math.ceil((at - d) / 86400000));
};
const lateText = (t, at) => {
  const n = lateDays(t, at);
  return n ? `늦음 · ${n}일` : "";
};
const dueText = (t) => {
  const d = dueOf(t);
  if (!d) return "마감 없음";
  const left = Math.ceil((d - new Date()) / 86400000);
  if (left < 0) return `마감 지남 (${t.due})`;
  if (left === 0) return `오늘까지 (${t.due})`;
  return `${t.due}까지 · ${left}일 남음`;
};

function renderTasks() {
  renderMySubmissions();
  // 과제·낸것·점수 어느 쪽이 바뀌어도 여기를 지난다. 알림도 여기서 함께 그린다.
  try { renderNotice(); } catch { /* 아직 화면이 없을 수 있다 */ }
  const box = $("tasks");
  if (!box || !state.me) return;
  const prof = state.isProfessor;
  const seen = prof ? state.tasks : state.tasks.filter((t) => t.open !== false);

  box.hidden = !prof && !seen.length;
  $("tasks-tools").hidden = !prof;
  $("tasks-sub").textContent = prof
    ? `모두 ${state.tasks.length}개 · 학생에게 열린 것 ${state.tasks.filter((t) => t.open !== false).length}개`
    : `${seen.length}개`;

  drawTaskFilm();

  if (!seen.length) {
    $("task-list").innerHTML = `<p class="empty">아직 낸 과제가 없습니다.</p>`;
    return;
  }

  $("task-list").innerHTML = seen.map((t) => {
    const mine = state.works[t.id];
    const late = mine && isLate(t, mine.updatedAt?.toDate ? mine.updatedAt.toDate() : null);
    const shut = dueOf(t) && dueOf(t) < new Date();
    const sc = mine ? state.scores[`${t.id}_${state.uid}`] : null;
    const pill = mine
      ? (sc && sc.score !== "" && sc.score != null
          ? `<span class="pill score">${esc(String(sc.score))}점</span>`
          : `<span class="pill done">냈음${late ? " · 늦음" : ""}</span>`)
      : shut ? `<span class="pill shut">마감</span>`
        : `<span class="pill open">내야 함</span>`;
    return `<li class="task${t.open === false ? " off" : ""}">
      <button class="task-go" type="button" data-task="${esc(t.id)}">
        <span class="task-body">
          <span class="task-head"><b>${esc(t.week)}주차</b>
            <span class="task-title">${esc(t.title)}</span></span>
          <span class="task-due">${esc(dueText(t))}${mine ? " · 제출 내용 보기" : ""}</span>
        </span>
        ${pill}
      </button>
      ${prof ? `<span class="task-acts">
        <button class="film-eye${t.open !== false ? " on" : ""}" type="button" data-topen="${esc(t.id)}">
          ${t.open !== false ? "열림" : "닫힘"}</button>
        <button class="lst-mark" type="button" data-tedit="${esc(t.id)}" title="고치기">✎</button>
        <button class="lst-del" type="button" data-tdel="${esc(t.id)}" title="지우기">×</button>
      </span>` : ""}
    </li>`;
  }).join("");

  $("task-list").querySelectorAll("[data-task]").forEach((el) => {
    el.addEventListener("click", () => openTask(el.dataset.task));
  });
  if (!prof) return;
  $("task-list").querySelectorAll("[data-topen]").forEach((el) => {
    el.addEventListener("click", async () => {
      const t = state.tasks.find((x) => x.id === el.dataset.topen);
      try { await setDoc(doc(db, TASKS, t.id), { ...t, open: t.open === false }, { merge: true }); }
      catch (e) { toast("바꾸지 못했습니다 (" + (e.code || e.message) + ")", true); }
    });
  });
  $("task-list").querySelectorAll("[data-tedit]").forEach((el) => {
    el.addEventListener("click", () => editTask(el.dataset.tedit));
  });
  $("task-list").querySelectorAll("[data-tdel]").forEach((el) => {
    el.addEventListener("click", async () => {
      const t = state.tasks.find((x) => x.id === el.dataset.tdel);
      if (!confirm(`${t.week}주차 "${t.title}" 과제를 지웁니다.` + "\n"
                 + "학생이 낸 것은 지워지지 않습니다.")) return;
      try { await deleteDoc(doc(db, TASKS, t.id)); toast("지웠습니다"); }
      catch (e) { toast("지우지 못했습니다 (" + (e.code || e.message) + ")", true); }
    });
  });
}

/* 과제 설명 영상.

   과제 목록 바로 위에 한 장 붙인다. 과제를 하러 온 학생이 가장 먼저 보는
   자리라서다. 강의 영상 목록에 끼우지 않은 까닭은, 그쪽은 장 번호와 장별
   썸네일로 짜여 있어 하나를 끼우면 번호가 어긋나기 때문이다.

   과목 설정(course.js)의 taskFilm 이 있는 과목에만 나온다. 썸네일은 유튜브가
   주는 것을 그대로 쓴다. 영상이 바뀌면 주소 한 줄만 고치면 그림도 따라온다. */
function drawTaskFilm() {
  const f = C.taskFilm;
  const list = $("task-list");
  let card = $("task-film");
  if (!f || !f.v || !list) { if (card) card.remove(); return; }

  if (!card) {
    card = document.createElement("a");
    card.id = "task-film";
    card.className = "task-film film-go";
    card.target = "_blank";
    card.rel = "noopener noreferrer";
    card.addEventListener("click", () => {
      if (state.me && !state.me.prof) {
        writeLog({ kind: "taskfilm", name: state.me.name, sid: state.me.sid });
      }
    });
    list.before(card);
  }
  card.href = `https://youtu.be/${f.v}`;
  card.setAttribute("aria-label", `${f.t || "과제 설명 영상"} 유튜브에서 보기`);
  card.innerHTML = `
    <span class="film-shot">
      <img src="https://i.ytimg.com/vi/${esc(f.v)}/mqdefault.jpg" alt="" width="320" height="180">
      <span class="film-play" aria-hidden="true">▶</span>
    </span>
    <span class="film-copy">
      <span class="film-no">VIDEO</span>
      <span class="film-title">${esc(f.t || "과제 설명 영상")}</span>
      ${f.sub ? `<span class="task-film-sub">${esc(f.sub)} ↗</span>` : ""}
    </span>`;
}

function renderMySubmissions() {
  if (!OWN_SUBMISSIONS || !$("tasks")) return;
  let box = $("my-submissions");
  if (!box) {
    box = document.createElement("section");
    box.id = "my-submissions";
    box.className = "tasks";
    box.setAttribute("aria-live", "polite");
    $("tasks").before(box);
  }
  box.hidden = !state.me || state.isProfessor;
  if (box.hidden) return;
  const rows = Object.values(state.works);
  box.innerHTML = '<h2 class="block-title">내 제출 내역</h2>'
    + (state.worksStatus === "error"
      ? '<p role="alert">제출 내역을 불러오지 못했습니다. 미제출 상태가 아닙니다.</p><button class="btn-line" id="my-retry" type="button">다시 불러오기</button>'
      : state.worksStatus !== "ready" ? '<p>제출 내역을 불러오는 중입니다.</p>'
      : !rows.length ? '<p class="empty">아직 제출한 과제가 없습니다.</p>'
      : '<ul class="task-list">' + rows.sort((a, b) => (when(b.updatedAt)?.getTime() || 0) - (when(a.updatedAt)?.getTime() || 0)).map((w) => {
        const t = state.tasks.find((x) => x.id === w.taskId);
        const made = stamp(when(w.createdAt));
        const fixed = stamp(when(w.updatedAt));
        return `<li class="task"><button class="task-go" type="button" data-my-task="${esc(w.taskId)}">
          <span class="task-body"><span class="task-head"><span class="task-title">${esc(t ? `${t.week}주차 · ${t.title}` : "제출한 과제")}</span></span>
          <span class="task-due">최초 제출 ${esc(made || "확인 중")} · 마지막 저장 ${esc(fixed || "확인 중")}</span></span>
          <span class="pill done">제출 완료</span></button></li>`;
      }).join("") + '</ul>');
  $("my-retry")?.addEventListener("click", watchWorks);
  box.querySelectorAll("[data-my-task]").forEach((el) => {
    el.addEventListener("click", () => openTask(el.dataset.myTask));
  });
}

function installStudentInbox() {
  if (!OWN_SUBMISSIONS || !state.isProfessor || $("p-student-inbox")) return;
  const button = document.createElement("button");
  button.id = "p-student-inbox";
  button.type = "button";
  button.className = "btn-line";
  button.textContent = "학생별 제출함";
  $("p-works").after(button);
  button.addEventListener("click", () => {
    state.making = false;
    state.view = "student-inbox";
    renderStudentInbox();
    $("prof-body").scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function refreshStudentInbox() {
  if (state.isProfessor && state.view === "student-inbox") renderStudentInbox();
}

function inboxStudents() {
  const students = new Map();
  for (const r of [...state.roster, ...state.allWorks, ...state.intros, ...state.all]) {
    const sid = String(r.sid || "").trim();
    if (sid && !students.has(sid)) students.set(sid, { sid, name: r.name || "" });
  }
  return [...students.values()].sort((a, b) => a.sid.localeCompare(b.sid, "ko", { numeric: true }));
}

function inboxRows(rows, sid) {
  return rows.filter((r) => String(r.sid || "").trim() === sid)
    .sort((a, b) => (when(b.updatedAt || b.submittedAt)?.getTime() || 0)
      - (when(a.updatedAt || a.submittedAt)?.getTime() || 0));
}

function inboxStatus(status, content) {
  if (status === "error") return '<p role="alert">불러오지 못했습니다. 새로고침해 주세요.</p>';
  if (status !== "ready") return '<p>불러오는 중입니다.</p>';
  return content;
}

function renderStudentInbox() {
  if (!OWN_SUBMISSIONS || !state.isProfessor) return;
  const body = $("prof-body");
  const students = inboxStudents();
  const sid = state.inboxSid || "";
  const student = students.find((r) => r.sid === sid);
  const works = inboxRows(state.allWorks, sid);
  const intros = inboxRows(state.intros, sid);
  const answers = inboxRows(state.all, sid);
  body.innerHTML = `<section class="student-inbox">
    <div class="lst-bar"><h3>학생별 제출함</h3><button class="btn-line" id="inbox-back" type="button">교수 화면</button></div>
    <label for="inbox-student">학생</label>
    <select class="lst-sort" id="inbox-student"><option value="">학생 선택</option>${students.map((r) =>
      `<option value="${esc(r.sid)}"${r.sid === sid ? " selected" : ""}>${esc(r.name)} · ${esc(r.sid)}</option>`).join("")}</select>
    ${student ? `<h3>${esc(student.name)} · ${esc(student.sid)} <span class="tag">읽기 전용</span></h3>
      <h4>과제 · ${works.length}건</h4>${inboxStatus(state.worksStatus, works.length ? works.map((w) => {
        const t = state.tasks.find((r) => r.id === w.taskId);
        const score = state.scores[w.id];
        return `<article class="inbox-entry"><h4>${esc(t ? `${t.week}주차 · ${t.title}` : "이전 과제")}</h4>
          <p class="films-sub">최초 제출 ${esc(stamp(when(w.createdAt)) || "기록 없음")} · 마지막 저장 ${esc(stamp(when(w.updatedAt)) || "기록 없음")}</p>
          ${w.photoUrl ? `<img class="inbox-photo" src="${esc(w.photoUrl)}" alt="제출한 사진" loading="lazy">` : ""}
          <p class="inbox-text">${esc(w.text)}</p>
          ${w.attachment ? workAttachmentButton(w) : ""}
          ${score && score.score !== "" && score.score != null ? `<p><b>점수</b> ${esc(score.score)}점</p>` : ""}
          ${score?.memo ? `<p class="inbox-text"><b>교수 피드백</b> ${esc(score.memo)}</p>` : ""}
          ${w.reply ? `<p class="inbox-text"><b>학생 회신</b> ${esc(w.reply)}</p>` : ""}</article>`;
      }).join("") : '<p class="empty">제출한 과제가 없습니다.</p>')}
      ${state.scoresStatus === "error" ? '<p role="alert">점수와 피드백을 불러오지 못했습니다.</p>' : ""}
      <h4>${esc(C.intro.title)} · ${intros.length}건</h4>${inboxStatus(state.introsStatus, intros.length ? intros.map((r) =>
        `<article class="inbox-entry"><p class="films-sub">${esc(stamp(when(r.updatedAt)) || "기록 없음")}</p>
          ${r.photoUrl ? `<img class="inbox-photo" src="${esc(r.photoUrl)}" alt="제출한 사진" loading="lazy">` : ""}
          ${saidHtml(r)}</article>`).join("") : '<p class="empty">제출 내역이 없습니다.</p>')}
      <h4>퀴즈 · ${answers.length}건</h4>${inboxStatus(state.answersStatus, answers.length ? answers.map((a) => {
        const q = state.quizzes.find((r) => r.id === a.quizId);
        return `<article class="inbox-entry"><h4>${esc(q?.title || "이전 퀴즈")}</h4>
          <p class="films-sub">${esc(stamp(when(a.submittedAt)) || "기록 없음")}</p>
          ${a.gradable ? `<p>${esc(a.right ?? 0)} / ${esc(a.gradable)}</p>` : ""}
          ${(a.picks || []).map((pick, i) => {
            const question = q?.questions?.[i];
            const answer = question?.type === "choice" ? question.options?.[Number(pick)] ?? pick : pick;
            return `<p class="inbox-text"><b>${esc(question?.text || `문항 ${i + 1}`)}</b><br>${esc(answer)}</p>`;
          }).join("")}</article>`;
      }).join("") : '<p class="empty">제출한 퀴즈가 없습니다.</p>')}`
      : '<p class="empty">학생을 선택하세요.</p>'}
    </section>`;
  $("inbox-student").addEventListener("change", (e) => {
    state.inboxSid = e.target.value;
    renderStudentInbox();
  });
  $("inbox-back").addEventListener("click", () => { state.view = "room"; renderProf(); });
}

function setTaskEditing(editing) {
  let edit = $("tv-edit");
  if (!edit) {
    edit = document.createElement("button");
    edit.id = "tv-edit";
    edit.type = "button";
    edit.className = "btn-line";
    edit.textContent = "제출 내용 수정";
    $("tv-send").before(edit);
    edit.addEventListener("click", () => setTaskEditing(true));
  }
  let cancel = $("tv-edit-cancel");
  if (!cancel) {
    cancel = document.createElement("button");
    cancel.id = "tv-edit-cancel";
    cancel.type = "button";
    cancel.className = "btn-line";
    cancel.textContent = "수정 취소";
    $("tv-send").after(cancel);
    cancel.addEventListener("click", () => openTask(state.taskNow.id));
  }
  const archived = state.taskNow.archived || state.taskNow.open === false;
  const mine = state.works[state.taskNow.id];
  $("tv-text").readOnly = !editing;
  $("tv-pick").disabled = !editing;
  $("tv-file").disabled = !editing;
  if ($("tv-attachment")) $("tv-attachment").disabled = !editing;
  if ($("tv-nophoto")) $("tv-nophoto").disabled = !editing;
  $("tv-send").hidden = !editing || archived;
  edit.hidden = editing || archived;
  cancel.hidden = !editing || !mine;
}

/* 학생이 과제를 내는 화면 */
function openTask(id) {
  if (OWN_SUBMISSIONS && !state.isProfessor && state.worksStatus !== "ready") {
    toast("제출 내역을 먼저 확인해야 합니다. 잠시 후 다시 시도해 주세요.", true);
    return;
  }
  const t = state.tasks.find((x) => x.id === id)
    || (OWN_SUBMISSIONS && state.works[id] ? { id, week: "이전", title: "제출한 과제", archived: true } : null);
  if (!t) return;
  state.taskNow = t;
  state.taskPhoto = null;
  state.view = "task";

  const mine = state.works[t.id];
  state.taskAttachment = null;
  if ($("tv-attachment")) {
    $("tv-attachment").value = "";
    $("tv-attachment-status").textContent = "";
    $("tv-attachment-saved").innerHTML = mine?.attachment ? workAttachmentButton(mine) : "";
  }
  $("room").hidden = true;
  $("taskview").hidden = false;
  $("tv-week").textContent = `${t.week}주차`;
  $("tv-title").textContent = t.title;
  $("tv-guide").textContent = t.guide || "";
  $("tv-guide").hidden = !t.guide;
  $("tv-due").textContent = dueText(t);

  // 이미 낸 과제면 그 사실과 낸 때를 밝혀 준다. 화면만 봐서는 새로 내는 것인지
  // 고치는 것인지 알 수 없어, 다시 낼 수 있다는 것을 모르고 지나친다.
  const done = $("tv-done");
  done.hidden = !mine;
  if (mine) {
    const made = when(mine.createdAt) || when(mine.updatedAt);
    const fixed = when(mine.updatedAt);
    const edited = made && fixed && fixed - made > 60000;
    $("tv-done-when").textContent = !fixed ? ""
      : edited
        ? `${made.toLocaleString("ko-KR")} 에 내고, ${fixed.toLocaleString("ko-KR")} 에 고쳤습니다.`
        : `${fixed.toLocaleString("ko-KR")} 에 냈습니다.`;
  }
  $("tv-send").textContent = mine ? "고쳐서 다시 내기" : "제출하기";

  // 늦었으면 학생 본인도 알아야 한다. 감점 요인이라 모르고 지나가면 안 된다.
  const warn = $("tv-late");
  const n = mine ? lateDays(t, when(mine.updatedAt)) : 0;
  const shut = dueOf(t) && dueOf(t) < new Date();
  if (n) {
    warn.hidden = false;
    warn.innerHTML = `<b>마감이 지난 뒤 낸 과제입니다 · ${n}일 늦음</b>`
      + `<span>마감 ${esc(t.due)} · 낸 때 ${esc(stamp(when(mine.updatedAt)))}</span>`
      + `<span>감점될 수 있습니다.</span>`;
  } else if (shut && !mine) {
    warn.hidden = false;
    warn.innerHTML = `<b>마감이 지났습니다</b>`
      + `<span>마감 ${esc(t.due)}. 지금 내면 늦은 제출로 기록되고 감점될 수 있습니다.</span>`;
  } else {
    warn.hidden = true;
  }

  const pv = $("tv-preview");
  pv.src = mine?.photoUrl || "";
  pv.hidden = !mine?.photoUrl;
  $("tv-pick-say").hidden = Boolean(mine?.photoUrl);
  $("tv-text").value = mine?.text || "";
  $("tv-n").textContent = String(($("tv-text").value || "").length);
  $("tv-error").hidden = true;

  if (OWN_SUBMISSIONS) {
    if ($("tv-nophoto")) $("tv-nophoto").checked = Boolean(mine && !mine.photoUrl);
    $("tv-pick").hidden = Boolean(mine && !mine.photoUrl);
    setTaskEditing(!mine && !t.archived && t.open !== false);
  }

  // 점수나 한마디가 있으면 보여 준다. 남의 것은 서버가 막아 읽히지 않는다.
  // 점수 없이 한마디만 남길 수도 있으므로 둘을 따로 따진다.
  const sc = state.scores[`${t.id}_${state.uid}`];
  const box = $("tv-score");
  const hasScore = sc && sc.score !== "" && sc.score != null;
  const hasMemo = Boolean(sc && sc.memo);
  box.hidden = !(hasScore || hasMemo);
  $("tv-score-n").textContent = hasScore ? String(sc.score) : "";
  $("tv-score-n").hidden = !hasScore;
  $("tv-score-memo").textContent = hasMemo ? sc.memo : "";
  $("tv-score-memo").hidden = !hasMemo;

  // 한마디가 있으면 회신칸을 연다. 열어 본 것으로 치고 알림에서 지운다.
  // mine 은 이 함수 위에서 이미 잡아 두었다. 다시 선언하면 모듈 전체가 죽는다.
  $("tv-reply").hidden = !hasMemo;
  if (hasMemo) {
    $("tv-reply-text").value = mine?.reply || "";
    const sent = mine?.replyAt ? stamp(when(mine.replyAt)) : "";
    $("tv-reply-sent").textContent = sent ? `${sent} 에 보냈습니다` : "";
    $("tv-reply-sent").hidden = !sent;
    markMemoSeen(t.id);
    renderNotice();
  }
  window.scrollTo({ top: 0 });
}

$("tv-reply-send")?.addEventListener("click", async () => {
  const t = state.taskNow;
  const btn = $("tv-reply-send");
  const w = state.works[t.id];
  if (!w) return;
  const reply = $("tv-reply-text").value.trim().slice(0, 500);
  if (!reply) { toast("회신할 말을 적어 주세요", true); return; }
  btn.disabled = true;
  try {
    // 회신은 학생이 제 과제 문서에 담는다. 그래서 규칙을 손대지 않아도 된다.
    await setDoc(doc(db, WORKS, `${t.id}_${state.uid}`),
                 { ...w, reply, replyAt: serverTimestamp(), memoSeenAt: serverTimestamp() });
    w.reply = reply;
    w.replyAt = new Date();
    $("tv-reply-sent").textContent = "방금 보냈습니다";
    $("tv-reply-sent").hidden = false;
    toast("교수님께 회신했습니다");
    renderNotice();
  } catch (e) {
    toast("보내지 못했습니다 (" + (e.code || e.message) + ")", true);
  } finally {
    btn.disabled = false;
  }
});

$("tv-back").addEventListener("click", () => {
  state.view = "room";
  $("taskview").hidden = true;
  $("room").hidden = false;
  render();
});

$("tv-text").addEventListener("input", (e) => {
  $("tv-n").textContent = String(e.target.value.length);
});

$("tv-pick").addEventListener("click", () => $("tv-file").click());
$("tv-file").addEventListener("change", async (e) => {
  const f = e.target.files?.[0];
  e.target.value = "";
  if (!f) return;
  const err = $("tv-error");
  err.hidden = true;
  const say = $("tv-pick-say");
  const was = say.innerHTML;
  say.hidden = false;
  say.innerHTML = "<b>사진을 준비하는 중…</b>";
  try {
    let blob;
    try { blob = await within(25000, shrink(f), "시간이 지났습니다"); }
    catch { if (f.size <= 5 * 1024 * 1024) blob = f; }
    if (!blob) throw new Error("이 사진은 처리하지 못했습니다");
    state.taskPhoto = blob;
    const pv = $("tv-preview");
    if (pv.dataset.blob) URL.revokeObjectURL(pv.src);
    pv.src = URL.createObjectURL(blob);
    pv.dataset.blob = "1";
    pv.hidden = false;
    say.hidden = true;
    toast(`사진 준비 끝 · ${Math.round(blob.size / 1024)}KB`);
  } catch (ex) {
    err.textContent = ex.message + ". 앨범에서 다른 사진을 골라 보세요.";
    err.hidden = false;
  } finally {
    say.innerHTML = was;
  }
});

$("tv-nophoto")?.addEventListener("change", (e) => {
  // 체크하면 사진 칸을 아예 감춘다. 흐리게만 두면 눌러 보게 되고, 눌리면 또 헷갈린다.
  const off = e.target.checked;
  $("tv-pick").hidden = off;
  if (off) {
    state.taskPhoto = null;
    const pv = $("tv-preview");
    if (pv.dataset.blob) { URL.revokeObjectURL(pv.src); pv.dataset.blob = ""; }
    pv.hidden = true;
    $("tv-pick-say").hidden = false;
    $("tv-file").value = "";
  }
});

$("tv-attachment")?.addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  const status = $("tv-attachment-status");
  state.taskAttachment = null;
  status.textContent = "";
  if (!file) return;
  if (!file.size || file.size > WORK_FILE_MAX_BYTES) {
    event.target.value = "";
    status.textContent = !file.size ? "빈 파일은 올릴 수 없습니다." : "파일 크기 제한은 100MB입니다.";
    return;
  }
  state.taskAttachment = file;
  status.textContent = "첨부할 파일: " + file.name;
});

$("tv-send").addEventListener("click", async () => {
  const t = state.taskNow;
  const err = $("tv-error");
  const btn = $("tv-send");
  const text = $("tv-text").value.trim().slice(0, WORK_MAX);
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  err.hidden = true;

  const mine = state.works[t.id];
  if (!state.uid) return fail("아직 연결 중입니다. 잠시 뒤에 다시 눌러 주세요.");
  if (OWN_SUBMISSIONS && (state.worksStatus !== "ready" || t.archived || t.open === false))
    return fail("현재 제출할 수 없는 과제입니다. 목록에서 다시 확인해 주세요.");
  const file = state.taskAttachment;
  const hasAttachment = file || (mine && workAttachmentRef(mine));
  const noPhoto = $("tv-nophoto")?.checked || (hasAttachment && !state.taskPhoto && !mine?.photoUrl);
  if (!noPhoto && !state.taskPhoto && !mine?.photoUrl)
    return fail("사진을 한 장 골라 주세요. 사진 없이 내려면 아래 '사진 없이 냅니다'를 체크하세요.");
  if (text.length < 10 && !hasAttachment) return fail("글을 열 글자 이상 적어 주세요.");
  if (file && (!file.size || file.size > WORK_FILE_MAX_BYTES))
    return fail("파일 크기 제한은 100MB입니다.");

  btn.disabled = true;
  btn.textContent = "보내는 중…";
  const input = $("tv-attachment");
  if (input) input.disabled = true;
  let uploaded = null;
  let stored = false;
  try {
    let url = mine?.photoUrl || "";
    let path = mine?.photoPath || "";
    if (state.taskPhoto) {
      path = `${WORKS}/${state.uid}/${t.id}.jpg`;
      const r = storageRef(store, path);
      await uploadBytes(r, state.taskPhoto, { contentType: "image/jpeg" });
      url = await getDownloadURL(r);
    }
    let attachment;
    if (file) {
      const name = [...file.name].slice(0, 180).join("");
      const path = workAttachmentPrefix(state.uid, t.id) + crypto.randomUUID();
      uploaded = storageRef(store, path);
      const encodedName = encodeURIComponent(name).replace(/['()*]/g, (character) =>
        "%" + character.charCodeAt(0).toString(16));
      const upload = uploadBytesResumable(uploaded, file, {
        contentType: "application/octet-stream",
        contentDisposition: "attachment; filename*=UTF-8''" + encodedName,
      });
      upload.on("state_changed", (progress) => {
        btn.textContent = "파일 올리는 중 " + Math.floor(100 * progress.bytesTransferred / progress.totalBytes) + "%";
      });
      await upload;
      attachment = { name, path };
    }
    const payload = {
      ...(attachment ? { attachment } : {}),
      taskId: t.id, uid: state.uid,
      name: state.me.name, sid: state.me.sid,
      text, photoUrl: noPhoto ? "" : url, photoPath: noPhoto ? "" : path,
      createdAt: mine?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, WORKS, `${t.id}_${state.uid}`), payload, { merge: true });
    stored = true;
    const previous = attachment && mine && workAttachmentRef(mine);
    if (previous) await deleteObject(previous).catch(() => {});
    if (OWN_SUBMISSIONS) {
      state.works[t.id] = { ...mine, ...payload, id: `${t.id}_${state.uid}`,
        createdAt: mine?.createdAt || new Date(), updatedAt: new Date() };
    }
    writeLog({ kind: "work", taskId: t.id, sid: state.me.sid, name: state.me.name });
    state.taskPhoto = null;
    toast("과제를 냈습니다");
    renderTasks();
    openTask(t.id);
  } catch (ex) {
    if (uploaded && !stored) await deleteObject(uploaded).catch(() => {});
    // 실패도 남긴다. 성공만 기록하면 학생이 못 냈다고 할 때 짚을 자리가 없다.
    writeLog({ kind: "work_fail", taskId: t.id, sid: state.me.sid, name: state.me.name,
               why: String(ex.code || ex.message).slice(0, 120) });
    fail("보내지 못했습니다. 연결을 확인하고 다시 눌러 주세요. (" + (ex.code || ex.message) + ")");
  } finally {
    btn.disabled = false;
    if (input && state.taskNow === t) input.disabled = btn.hidden;
    btn.textContent = state.works[t.id] ? "고쳐서 다시 내기" : "제출하기";
  }
});

/* 교수: 과제 만들기와 고치기.
   창을 네 번 띄워 하나씩 묻지 않는다. 한 화면에서 다 넣고, 날짜는 달력에서 고른다.
   손으로 치면 형식이 틀리기 쉽고, 틀리면 마감이 없는 것으로 넘어가 버린다. */
let taskEditing = null;

function openSheet(t) {
  taskEditing = t;
  $("tsheet-title").textContent = t ? "과제 고치기" : "과제 내기";
  $("ts-save").textContent = t ? "고치기" : "만들기";
  $("ts-week").value = t ? t.week : String(state.tasks.length + 1);
  $("ts-title").value = t ? t.title : "";
  $("ts-guide").value = t ? (t.guide || "") : "";
  $("ts-due").value = t ? (t.due || "") : "";
  $("ts-nodue").checked = t ? !t.due : false;
  $("ts-due").disabled = $("ts-nodue").checked;
  $("ts-error").hidden = true;
  $("tsheet").hidden = false;
  setTimeout(() => $("ts-title").focus(), 60);
}

function closeSheet() {
  $("tsheet").hidden = true;
  taskEditing = null;
}

$("ts-cancel").addEventListener("click", closeSheet);
$("tsheet").addEventListener("click", (e) => { if (e.target.id === "tsheet") closeSheet(); });
$("ts-nodue").addEventListener("change", (e) => {
  $("ts-due").disabled = e.target.checked;
  if (e.target.checked) $("ts-due").value = "";
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("tsheet").hidden) closeSheet();
});

$("tsheet-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("ts-error");
  const btn = $("ts-save");
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  err.hidden = true;

  const week = String($("ts-week").value).trim();
  const title = $("ts-title").value.trim();
  const guide = $("ts-guide").value.trim();
  const due = $("ts-nodue").checked ? "" : $("ts-due").value.trim();

  if (!week) return fail("몇 주차인지 넣어 주세요.");
  if (!title) return fail("제목을 넣어 주세요.");

  btn.disabled = true;
  try {
    if (taskEditing) {
      // open 은 건드리지 않는다. 고친다고 열리거나 닫히면 놀란다.
      await setDoc(doc(db, TASKS, taskEditing.id),
                   { week, title, guide, due, at: serverTimestamp() }, { merge: true });
      toast("과제를 고쳤습니다");
    } else {
      await addDoc(collection(db, TASKS),
                   { week, title, guide, due, open: true, at: serverTimestamp() });
      toast("과제를 냈습니다");
    }
    closeSheet();
  } catch (ex) {
    fail((taskEditing ? "고치지" : "만들지") + " 못했습니다 (" + (ex.code || ex.message) + ")");
  } finally {
    btn.disabled = false;
  }
});

$("p-task-new").addEventListener("click", () => openSheet(null));

function editTask(id) {
  const t = state.tasks.find((x) => x.id === id);
  if (t) openSheet(t);
}

/* 교수: 낸 과제 모아보기. 발표에도 쓴다. */
function workRows() {
  const t = state.taskPick || (state.tasks[0] || {});
  return state.allWorks
    .filter((w) => w.taskId === t.id)
    .sort((a, b) => String(a.sid).localeCompare(String(b.sid)));
}

const sc = (workId) => state.scores[workId] || {};

/* 점수를 매긴다. 빈칸으로 두면 점수를 지운다. */
/* 과제에 남기는 교수의 한마디. 점수와 같은 문서에 두되 서로 지우지 않는다.
   학생 화면에서는 점수 아래에 그대로 보인다. */
/* 교수가 남긴 한마디 가운데 학생이 아직 못 본 것.
   '본 때' 는 학생이 제 과제 문서에 적는다. 점수 문서는 교수만 쓸 수 있기 때문이다.
   교수가 한마디를 고치면 at 이 갱신되므로 다시 안 본 것이 된다. */
function unseenMemos() {
  if (!state.uid) return [];
  const out = [];
  for (const t of state.tasks) {
    const w = state.works[t.id];
    if (!w) continue;
    const sc = state.scores[`${t.id}_${state.uid}`];
    if (!sc || !sc.memo) continue;
    const said = when(sc.at) || 0;
    const seen = when(w.memoSeenAt) || 0;
    if (said > seen) out.push({ task: t, memo: sc.memo });
  }
  return out;
}

function renderNotice() {
  const box = $("room-notice");
  if (!box) return;
  const rows = unseenMemos();
  box.hidden = rows.length === 0;
  if (!rows.length) return;
  box.innerHTML = `<b>교수님이 한마디를 남겼습니다</b>`
    + rows.map((r) => `<button class="room-notice-go" type="button" data-notice="${esc(r.task.id)}">
         <span class="rn-task">${esc(r.task.week)}주차 · ${esc(r.task.title)}</span>
         <span class="rn-memo">${esc(r.memo)}</span></button>`).join("");
  box.querySelectorAll("[data-notice]").forEach((el) => {
    el.addEventListener("click", () => openTask(el.dataset.notice));
  });
}

/* 한마디를 봤다고 표시한다. 실패해도 학생을 붙잡지 않는다. */
async function markMemoSeen(taskId) {
  const w = state.works[taskId];
  if (!w) return;
  try {
    await setDoc(doc(db, WORKS, `${taskId}_${state.uid}`),
                 { ...w, memoSeenAt: serverTimestamp() });
    w.memoSeenAt = new Date();
  } catch { /* 다음에 다시 표시된다 */ }
}

async function putMemo(workId, raw) {
  const w = state.allWorks.find((x) => x.id === workId);
  if (!w) return;
  const memo = String(raw).trim().slice(0, 300);
  const now = sc(workId);
  try {
    if (!memo && now.score === undefined) {
      await deleteDoc(doc(db, SCORES, workId));
      toast("한마디를 지웠습니다");
      return;
    }
    await setDoc(doc(db, SCORES, workId), {
      uid: w.uid, taskId: w.taskId, sid: w.sid, name: w.name,
      score: now.score ?? null, memo, at: serverTimestamp(),
    });
    toast(memo ? `${w.name} 한마디를 남겼습니다` : `${w.name} 한마디를 지웠습니다`);
  } catch (e) {
    toast("남기지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

async function putScore(workId, raw) {
  const w = state.allWorks.find((x) => x.id === workId);
  if (!w) return;
  const v = String(raw).trim();
  try {
    if (v === "") {
      const memo = sc(workId).memo || "";
      if (memo) {
        // 한마디가 남아 있으면 점수만 비운다. 문서를 지우면 한마디까지 사라진다.
        await setDoc(doc(db, SCORES, workId), {
          uid: w.uid, taskId: w.taskId, sid: w.sid, name: w.name,
          score: null, memo, at: serverTimestamp(),
        });
      } else {
        await deleteDoc(doc(db, SCORES, workId));
      }
      toast("점수를 지웠습니다");
      return;
    }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 100) { toast("0 에서 100 사이로 넣어 주세요", true); return; }
    await setDoc(doc(db, SCORES, workId), {
      uid: w.uid, taskId: w.taskId, sid: w.sid, name: w.name,
      score: n, memo: sc(workId).memo || "", at: serverTimestamp(),
    });
    toast(`${w.name} ${n}점`);
  } catch (e) {
    toast("매기지 못했습니다 (" + (e.code || e.message) + ")", true);
  }
}

function renderWorksAll() {
  const body = $("prof-body");
  if (!state.tasks.length) {
    body.innerHTML = `<p class="empty">아직 낸 과제가 없습니다.</p>`;
    return;
  }
  if (!state.taskPick) state.taskPick = state.tasks[0];
  const rows = workRows();
  const gave = new Set(rows.map((r) => String(r.sid)));
  const miss = state.roster.filter((r) => !gave.has(String(r.sid)));

  body.innerHTML = `<div class="lst-bar">
      <p class="lst-count"><b>${rows.length}명</b>이 냈습니다`
      + (state.roster.length ? ` · 안 낸 사람 <b>${miss.length}</b>` : "") + `</p>
      <div class="lst-tools">
        <select class="lst-sort" id="wk-pick">${state.tasks.map((t) =>
          `<option value="${esc(t.id)}"${t.id === state.taskPick.id ? " selected" : ""}>
            ${esc(t.week)}주차 · ${esc(t.title)}</option>`).join("")}</select>
        <button class="btn-go" id="wk-show" type="button">발표 화면</button>
        <button class="btn-line" id="wk-csv" type="button">CSV</button>
      </div>
    </div>`
    + (rows.length ? `<ul class="lst">${rows.map((r, i) => {
      const made = when(r.createdAt) || when(r.updatedAt);
      const fixed = when(r.updatedAt);
      const edited = made && fixed && fixed - made > 60000;
      // 늦었는지는 '마지막으로 낸 때' 로 따진다. 마감 뒤에 고친 것도 늦은 것이다.
      const late = isLate(state.taskPick, fixed);
      return `<li class="lst-row">
        <span class="lst-no">${i + 1}</span>
        <button class="lst-open" type="button" data-wi="${i}">
          ${r.photoUrl ? `<img src="${esc(r.photoUrl)}" alt="" loading="lazy">`
                       : `<span class="lst-nophoto">사진<br>없음</span>`}
          <span class="lst-body"><span class="lst-who">
            <b>${esc(r.name)}</b><span class="lst-sid">${esc(r.sid)}</span>
            ${edited ? `<span class="tag">고침</span>` : ""}
            ${late ? `<span class="tag warn">${esc(lateText(state.taskPick, fixed))}</span>` : ""}
            ${r.reply ? `<span class="tag ok">회신</span>` : ""}
            ${sc(r.id).memo && !r.memoSeenAt ? `<span class="tag">안 읽음</span>` : ""}</span>
            <span class="lst-text">${esc(r.text)}</span>
            ${r.reply ? `<span class="lst-reply"><b>회신</b> ${esc(r.reply)}
              <em>${r.replyAt ? stamp(when(r.replyAt)) : ""}</em></span>` : ""}</span>
          <span class="lst-when">${stamp(fixed)}${edited ? `<br><small>처음 ${stamp(made)}</small>` : ""}</span>
        </button>
        <span class="lst-acts">
          ${r.attachment ? workAttachmentButton(r) : ""}
          <input class="wk-score" type="number" min="0" max="100" inputmode="numeric"
                 data-score="${esc(r.id)}" value="${esc(String(sc(r.id).score ?? ""))}"
                 placeholder="점수" title="점수를 넣고 화면 밖을 누르면 저장됩니다">
          <input class="wk-memo" type="text" maxlength="300"
                 data-memo="${esc(r.id)}" value="${esc(sc(r.id).memo || "")}"
                 placeholder="한마디" title="학생에게 보일 한마디입니다. 적고 화면 밖을 누르면 저장됩니다">
          <button class="lst-del" type="button" data-wdel="${esc(r.id)}" title="지우기">×</button>
        </span>
      </li>`;
    }).join("")}</ul>` : `<p class="empty">이 과제는 아직 아무도 내지 않았습니다.</p>`);

  body.querySelectorAll("[data-score]").forEach((el) => {
    el.addEventListener("change", () => putScore(el.dataset.score, el.value));
  });
  body.querySelectorAll("[data-memo]").forEach((el) => {
    el.addEventListener("change", () => putMemo(el.dataset.memo, el.value));
  });
  body.querySelectorAll("[data-wdel]").forEach((el) => {
    el.addEventListener("click", () => dropWork(el.dataset.wdel));
  });

  $("wk-pick").addEventListener("change", (e) => {
    state.taskPick = state.tasks.find((t) => t.id === e.target.value);
    renderWorksAll();
  });
  $("wk-show").addEventListener("click", () => openWorkShow(0));
  $("wk-csv").addEventListener("click", worksCsv);
  body.querySelectorAll("[data-wi]").forEach((el) => {
    el.addEventListener("click", () => openWorkShow(Number(el.dataset.wi)));
  });
}

$("p-works").addEventListener("click", () => {
  state.view = "works";
  renderWorksAll();
});

function worksCsv() {
  const rows = workRows();
  if (!rows.length) { toast("내려받을 것이 없습니다", true); return; }
  const t = state.taskPick;
  const head = ["번호", "이름", "학번", "처음 낸 때", "마지막 수정", "고침", "늦음", "늦은 일수", "점수", "글", "사진 주소"];
  const body = rows.map((r, i) => {
    const made = when(r.createdAt) || when(r.updatedAt);
    const fixed = when(r.updatedAt);
    const edited = made && fixed && fixed - made > 60000;
    return [i + 1, r.name, r.sid,
      made ? made.toLocaleString("ko-KR") : "",
      fixed ? fixed.toLocaleString("ko-KR") : "",
      edited ? "O" : "", isLate(t, fixed) ? "O" : "", lateDays(t, fixed) || "",
      sc(r.id).score ?? "", r.text, r.photoUrl || ""];
  });
  const csv = [head, ...body]
    .map((r) => r.map((c) => '"' + String(c).replace(/"/g, '"' + '"') + '"').join(","))
    .join("\r\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${C.name}_${t.week}주차_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* 과제 발표 화면. 자기소개 발표와 같은 자리를 쓴다. */
let workAt = 0;
function openWorkShow(i) {
  const rows = workRows();
  if (!rows.length) { toast("아직 낸 사람이 없습니다", true); return; }
  state.showKind = "work";
  workAt = Math.max(0, Math.min(i, rows.length - 1));
  $("show").hidden = false;
  document.body.classList.add("showing");
  paintWork();
}
function paintWork() {
  zoomShow(false);
  const rows = workRows();
  const r = rows[workAt];
  if (!r) { closeShow(); return; }
  const img = $("show-photo");
  img.src = r.photoUrl || "";
  img.hidden = !r.photoUrl;
  img.alt = r.name + " 학생이 낸 사진";
  $("show-name").textContent = r.name;
  $("show-sid").textContent = r.sid;
  $("show-text").innerHTML = linkify(r.text);
  fitShow(r.text);
  $("show-n").textContent = `${workAt + 1} / ${rows.length}`;
  $("show-prev").disabled = workAt === 0;
  $("show-next").disabled = workAt >= rows.length - 1;
}

/* ── 발표 화면 ────────────────────────────────
   강의실 스크린용이라 사진을 화면 높이에 맞춰 크게 놓고 글씨를 키웠다.
   진행은 화살표 키로 한다. 발표 중에 마우스를 찾는 것보다 그쪽이 빠르다. */
let showAt = 0;

function openShow(i) {
  state.showKind = "intro";
  const rows = introRows();
  if (!rows.length) { toast("아직 낸 학생이 없습니다", true); return; }
  showAt = Math.max(0, Math.min(i, rows.length - 1));
  $("show").hidden = false;
  document.body.classList.add("showing");
  paintShow();
}

/* 글 길이에 따라 발표 화면 배치를 바꾼다.
   짧은 소개는 사진을 크게 놓고 밑에 한 줄 받치는 것이 좋지만, 3천자짜리 글은
   그 자리에 들어가지 않는다. 길면 사진을 왼쪽으로 물리고 글을 옆에 세운다. */
function linkify(text) {
  return esc(String(text || "")).replace(
    /https?:\/\/[^\s<]+/g,
    (u) => `<a class="show-link" href="${u}" target="_blank" rel="noopener">${u}</a>`);
}

function fitShow(text) {
  const n = String(text || "").length;
  const el = $("show");
  // 사진이 없으면 글이 화면을 채워야 한다. 안 그러면 발표 화면이 텅 빈다.
  el.classList.toggle("nophoto", $("show-photo").hidden);
  el.classList.toggle("long", n > 300);
  el.classList.toggle("verylong", n > 900);

  // 끝까지 내렸으면 아래 그늘을 걷는다. 그늘이 남아 있으면 더 있는 줄 안다.
  const cap = el.querySelector("figcaption");
  if (!cap) return;
  cap.scrollTop = 0;
  cap.classList.remove("at-end");
  if (!cap.dataset.watch) {
    cap.dataset.watch = "1";
    cap.addEventListener("scroll", () => {
      const done = cap.scrollTop + cap.clientHeight >= cap.scrollHeight - 8;
      cap.classList.toggle("at-end", done);
    });
  }
}

function paintShow() {
  zoomShow(false);
  const rows = introRows();
  const r = rows[showAt];
  if (!r) { closeShow(); return; }
  const img = $("show-photo");
  img.src = r.photoUrl || "";
  img.hidden = !r.photoUrl;
  img.alt = r.name + " 학생이 낸 사진";
  $("show-name").textContent = r.name;
  $("show-sid").textContent = r.sid;
  $("show-text").innerHTML = saidHtml(r);
  fitShow(saidText(r));
  $("show-n").textContent = `${showAt + 1} / ${rows.length}`;
  $("show-prev").disabled = showAt === 0;
  $("show-next").disabled = showAt >= rows.length - 1;
}

function stepShow(d) {
  if (state.showKind === "work") {
    const rows = workRows();
    const next = workAt + d;
    if (next < 0 || next >= rows.length) return;
    workAt = next;
    paintWork();
    return;
  }
  const rows = introRows();
  const next = showAt + d;
  if (next < 0 || next >= rows.length) return;
  showAt = next;
  paintShow();
}

function closeShow() {
  $("show").hidden = true;
  document.body.classList.remove("showing");
}

/* 사진만 크게 보기.
   글과 사진은 서로 자리를 뺏는다. 발표 중에 사진을 자세히 볼 일이 생기면
   눌러서 화면을 통째로 사진에 내준다. 다시 누르면 돌아온다. */
function zoomShow(on) {
  const el = $("show");
  const now = on === undefined ? !el.classList.contains("zoom") : on;
  el.classList.toggle("zoom", now);
  $("show-zoom").textContent = now ? "글 보기" : "사진 크게";
}

$("show-photo").addEventListener("click", () => zoomShow());
$("show-zoom").addEventListener("click", () => zoomShow());

$("show-x").addEventListener("click", closeShow);
$("show-prev").addEventListener("click", () => stepShow(-1));
$("show-next").addEventListener("click", () => stepShow(1));

document.addEventListener("keydown", (e) => {
  if ($("show").hidden) return;
  if (e.key === "Escape") {
    if ($("show").classList.contains("zoom")) { zoomShow(false); return; }
    closeShow();
    return;
  }
  if (e.key === "f" || e.key === "F" || e.key === "Enter") { e.preventDefault(); zoomShow(); return; }
  if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === " ") {
    e.preventDefault(); stepShow(1);
  } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
    e.preventDefault(); stepShow(-1);
  }
});

/* ── 시작 ─────────────────────────────────── */
state.me = loadWho();
if (state.me) enterRoom(); else showGate();
setNet("", "연결 중…");

/* 교수 전용: 제출한 과제에서 학생 홈페이지를 모은다. 서버의 기존 교수 권한으로만 읽는다. */
function renderStudentSites() {
  if (!state.isProfessor || C.id !== 'cb') return;
  const host = $("prof-body");
  host.innerHTML = `<section class="student-sites" aria-labelledby="student-sites-title"><div class="student-sites-head"><div><h3 id="student-sites-title">학생 홈페이지 모아보기</h3><p>제출 글의 GitHub Pages 최상단 도메인을 학번별로 중복 없이 모았습니다.</p></div><button class="btn-line" id="sites-back" type="button">← 교수 화면</button></div><div class="student-sites-tools"><label>과제<select id="sites-task"><option value="">모든 과제 · 도메인 중복 제거</option>${state.tasks.map(t => `<option value="${esc(t.id)}">${esc(t.week)}주차 · ${esc(t.title)}</option>`).join('')}</select></label><label>학생 찾기<input id="sites-search" type="search" placeholder="이름·학번·사이트 주소" value="${esc(state.sitesSearch)}"></label><p id="sites-count" role="status"></p><button class="btn-line" id="sites-csv" type="button">학번·도메인 CSV</button></div><p class="student-sites-help">미리보기를 누르면 홈페이지가 새 창으로 열립니다. 빈 화면이 나오면 아래 링크로 직접 열어 주세요.</p><div id="student-sites-results"></div></section>`;
  $("sites-task").value = state.sitesTask;
  function draw() {
    const area = $("student-sites-results");
    if (state.worksStatus !== 'ready') {
      area.innerHTML = `<p class="empty">${state.worksStatus === 'error' ? '제출 자료를 불러오지 못했습니다. 연결을 확인한 뒤 다시 로그인해 주세요.' : '제출한 홈페이지를 불러오는 중…'}</p>`;
      $("sites-count").textContent = '';
      return;
    }
    const rows = studentSiteRows(state.allWorks, state.sitesTask, state.sitesSearch);
    $("sites-count").textContent = `${new Set(rows.map(row => row.sid || row.uid || row.id)).size}명 · ${rows.length}개 도메인`;
    area.innerHTML = studentSitesMarkup(rows, state.tasks);
  }
  $("sites-task").addEventListener('change', event => { state.sitesTask = event.target.value; draw(); });
  $("sites-search").addEventListener('input', event => { state.sitesSearch = event.target.value; draw(); });
  $("sites-csv").addEventListener('click', () => {
    if (!state.isProfessor || state.worksStatus !== 'ready') return;
    const rows = studentSiteRows(state.allWorks, state.sitesTask, state.sitesSearch);
    if (!rows.length) { toast('추출된 도메인이 없습니다', true); return; }
    const url = URL.createObjectURL(new Blob([studentSitesCsv(rows)], {type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url; link.download = '소비자행동_학생_GitHubPages_도메인.csv'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("sites-back").addEventListener('click', () => { state.view = 'room'; renderProf(); });
  draw();
}
$("p-student-sites")?.addEventListener('click', () => {
  if (!state.isProfessor || C.id !== 'cb') return;
  state.view = 'student-sites';
  renderStudentSites();
});
