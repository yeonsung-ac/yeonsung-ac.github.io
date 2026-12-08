"use strict";
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import { collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, getFirestore, runTransaction, serverTimestamp, setDoc } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";
import { firebaseConfig } from "../_class/firebase-config.js";
import { isProfessorUser } from "../../professor.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const session = doc(db, 'mgmt_presentation_grading', '2026-12-10');
const gradeCollection = collection(session, 'grades');
const byId = id => document.getElementById(id);
const fields = {name:'이름', studentId:'학번', language:'언어', duration:'실측 시간', concept:'개념 /35', structure:'근거·구성 /25', fluency:'유창성 /30', memo:'메모 / 결석'};
const maxima = {concept:35, structure:25, fluency:30};
const gradeFields = ['language','duration','concept','structure','fluency','memo'];
let records = [];
let authGeneration = 0;

function validRoster(roster) {
  return Array.isArray(roster) && roster.length === 30 &&
    roster.every((student,index) =>
      /^\d{10}$/.test(student?.studentId) &&
      typeof student.name === 'string' && student.name.trim() && student.name.length <= 100 &&
      (index === 0 || roster[index-1].studentId < student.studentId));
}
async function openWorkspace(generation) {
  const snapshot = await getDocFromServer(session);
  if (generation !== authGeneration) return;
  let roster = snapshot.data()?.roster;
  if (!snapshot.exists()) {
    const current = await getDocsFromServer(collection(db, 'mgmt_roster'));
    if (generation !== authGeneration) return;
    const source = current.docs.map(item => ({ studentId: item.id, name: item.data().name }));
    source.sort((first, second) => first.studentId.localeCompare(second.studentId));
    if (!validRoster(source)) throw new Error('수업 도우미에서 학번이 있는 수강생 30명을 찾을 수 없습니다.');
    roster = await runTransaction(db, async transaction => {
      const registered = await transaction.get(session);
      if (registered.exists()) return registered.data().roster;
      transaction.set(session, { roster: source, createdAt: serverTimestamp() });
      return source;
    });
    if (generation !== authGeneration) return;
  }
  if (!validRoster(roster)) throw new Error('등록된 명단을 확인할 수 없습니다.');
  const grades = await getDocsFromServer(gradeCollection);
  if (generation !== authGeneration) return;
  const byStudent = new Map(grades.docs.map(item => [item.id,item.data()]));
  records = roster.map(student => {
    const saved = byStudent.get(student.studentId);
    const record = Object.fromEntries(Object.keys(fields).map(key => [key, String(student[key] ?? saved?.[key] ?? (key === 'language' ? '한국어' : ''))]));
    record.completed = !!saved && results(record).total !== '';
    return record;
  });
  byId('rows').replaceChildren();
  records.forEach(renderStudent);
  populateStudentPicker();
  showEntry();
  updateCount();
  byId('gradingWorkspace').hidden = false;
  byId('accountMessage').textContent = '교수 계정으로 연결됐습니다.';
}
byId('signIn').onclick = async () => {
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch { byId('accountMessage').textContent = '로그인하지 못했습니다. 학교 구글 계정으로 다시 시도하세요.'; }
};
onAuthStateChanged(auth, async user => {
  const generation = ++authGeneration;
  clearPresentationTimer();
  records = [];
  byId('rows').replaceChildren();
  byId('resultList').replaceChildren();
  byId('gradingApp').hidden = true;
  byId('gradingWorkspace').hidden = true;
  const authorized = isProfessorUser(user);
  byId('signIn').hidden = authorized;
  if (!authorized) {
    byId('accountMessage').textContent = '학교 교수 계정으로 로그인하세요.';
    return;
  }
  byId('gradingApp').hidden = false;
  byId('accountMessage').textContent = '발표 채점 자료를 불러오는 중입니다.';
  try { await openWorkspace(generation); }
  catch (error) {
    if (generation !== authGeneration) return;
    byId('accountMessage').textContent = error.code
      ? '채점 자료를 불러오지 못했습니다. 연결과 접근 권한을 확인하세요.'
      : error.message;
  }
});
function timeScore(seconds) {
  if (seconds < 60) return 5;
  if (seconds <= 70) return 6;
  if (seconds <= 80) return 7;
  if (seconds <= 90) return 8;
  if (seconds < 120) return 9;
  return Math.max(5, 10 - Math.ceil(Math.max(0, seconds - 190) / 10));
}
function results(record) {
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(record.duration.trim());
  const seconds = match ? Number(match[1]) * 60 + Number(match[2]) : null;
  const time = seconds === null ? '' : timeScore(seconds);
  const validScores = Object.entries(maxima).every(([key,max]) => /^\d+$/.test(record[key]) && Number(record[key]) <= max);
  const total = time !== '' && validScores ? time + Object.keys(maxima).reduce((sum,key) => sum + Number(record[key]),0) : '';
  return {time,total};
}

function updateCount() {
  byId('count').textContent = '채점 완료 ' + records.filter(record => record.completed).length + ' / 30명';
}
function addOutput(row, label) {
  const wrapper = document.createElement('label');
  const output = document.createElement('output');
  const caption = document.createElement('span');
  caption.textContent = label;
  wrapper.append(caption,output);
  row.append(wrapper);
  return output;
}
function renderStudent(record,index) {
  const row = document.createElement('div');
  row.className = 'grid row';
  row.id = 'student-' + index;
  row.tabIndex = -1;
  const number = document.createElement('strong');
  number.textContent = index + 1;
  row.append(number);
  let time, total, memoField;
  const editableInputs = [];
  function update() {
    const summary = results(record);
    time.textContent = summary.time === '' ? '—' : summary.time;
    total.textContent = summary.total === '' ? '—' : summary.total;
  }
  for (const [key,label] of Object.entries(fields)) {
    if (key === 'memo') {
      time = addOutput(row,'시간 /10');
      total = addOutput(row,'합계 /100');
    }
    const wrapper = document.createElement('label');
    wrapper.className = key;
    const caption = document.createElement('span');
    caption.textContent = label;
    const input = document.createElement(key === 'language' ? 'select' : 'input');
    input.setAttribute('aria-label', (index + 1) + '번 ' + label);
    if (key === 'name' || key === 'studentId') { input.readOnly = true; input.tabIndex = -1; }
    if (key === 'language') for (const value of ['', '한국어', '영어']) input.add(new Option(value || '선택', value));
    if (key === 'duration') { input.placeholder = '0:00'; input.pattern = '\\d{1,3}:[0-5]\\d'; }
    if (key in maxima) { input.type = 'number'; input.min = '0'; input.max = maxima[key]; input.step = '1'; input.inputMode = 'numeric'; }
    if (key === 'memo') { input.maxLength = 1000; input.placeholder = '메모 / 결석'; }
    input.value = record[key];
    if (!input.readOnly) editableInputs.push(input);
    input.addEventListener('input',() => {
      record[key] = input.value;
      record.completed = false;
      feedback.textContent = '';
      update();
      updateCount();
      byId('status').textContent = '수정 중. 입력 완료를 누르면 저장됩니다.';
    });
    wrapper.append(caption,input);
    if (key === 'memo') memoField = wrapper;
    else row.append(wrapper);
  }
  const actions = document.createElement('div');
  actions.className = 'row-actions';
  const complete = document.createElement('button');
  complete.className = 'primary';
  complete.textContent = '입력 완료';
  complete.setAttribute('aria-label', (index + 1) + '번 입력 완료');
  const feedback = document.createElement('small');
  feedback.setAttribute('role','status');
  function updateCompletion() {
    feedback.textContent = record.completed ? '집계에 반영됨' : '';
  }
  complete.onclick = async () => {
    if (startedAt !== null) return;
    if (results(record).total === '' || !record.language) {
      feedback.textContent = '발표 언어, 실측 시간, 항목별 점수를 확인하세요.';
      return;
    }
    if (!isProfessorUser(auth.currentUser)) return;
    const generation = authGeneration;
    const grade = Object.fromEntries(gradeFields.map(key => [key, record[key]]));
    grade.duration = grade.duration.trim();
    for (const key of Object.keys(maxima)) grade[key] = String(Number(grade[key]));
    complete.disabled = true;
    editableInputs.forEach(input => { input.disabled = true; });
    feedback.textContent = '저장 중…';
    try {
      await setDoc(doc(gradeCollection, record.studentId), { ...grade, updatedAt: serverTimestamp() });
      if (generation !== authGeneration) return;
      record.completed = true;
      updateCompletion();
      updateCount();
      byId('status').textContent = '저장됨';
      showResults();
    } catch {
      feedback.textContent = '저장하지 못했습니다. 연결을 확인한 뒤 다시 누르세요.';
    } finally {
      complete.disabled = false;
      editableInputs.forEach(input => { input.disabled = false; });
    }
  };
  actions.append(complete,memoField,feedback);
  row.append(actions);
  update();
  updateCompletion();
  byId('rows').append(row);
}

function showEntry(index) {
  byId('resultPanel').hidden = true;
  byId('entryPanel').hidden = false;
  const next = index ?? records.findIndex(record => !record.completed);
  selectStudent(Math.max(next,0), true);
}
function confirmScoreDeletion(message) {
  const dialog = byId('deleteConfirmation');
  if (dialog.open) return Promise.resolve(false);
  byId('deleteQuestion').textContent = message;
  dialog.returnValue = 'cancel';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'delete'), { once:true });
    dialog.showModal();
  });
}
function showResults() {
  if (startedAt !== null) return;
  const list = byId('resultList');
  list.replaceChildren();
  const ranked = records
    .map((record,index) => ({ record,index,total:results(record).total }))
    .filter(({record,total}) => record.completed && total !== '')
    .sort((a,b) => b.total - a.total || a.index - b.index);
  ranked.forEach(({record,index,total}) => {
    const item = document.createElement('li');
    const person = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = (index + 1) + '번 ' + record.name;
    const details = document.createElement('p');
    details.textContent = record.studentId + ' · ' + record.language + ' · ' + record.duration;
    person.append(title,details);
    if (record.memo.trim()) {
      const memo = document.createElement('p');
      memo.className = 'result-memo';
      memo.textContent = '메모 · ' + record.memo;
      person.append(memo);
    }
    const actions = document.createElement('div');
    actions.className = 'result-actions';
    const score = document.createElement('strong');
    score.textContent = total + '점';
    const edit = document.createElement('button');
    edit.textContent = '수정';
    edit.setAttribute('aria-label',(index + 1) + '번 점수 수정');
    edit.onclick = () => showEntry(index);
    const remove = document.createElement('button');
    remove.textContent = '점수 삭제';
    remove.setAttribute('aria-label',(index + 1) + '번 점수 삭제');
    remove.onclick = async () => {
      if (!await confirmScoreDeletion((index + 1) + '번 ' + record.name + ' 학생의 시간, 점수, 메모를 삭제할까요? 삭제 후 다시 채점할 수 있습니다.')) return;
      if (!isProfessorUser(auth.currentUser)) return;
      const generation = authGeneration;
      remove.disabled = true;
      try {
        await deleteDoc(doc(gradeCollection, record.studentId));
      } catch {
        byId('status').textContent = '삭제하지 못했습니다. 연결을 확인한 뒤 다시 시도하세요.';
        return;
      } finally { remove.disabled = false; }
      if (generation !== authGeneration) return;
      record.language = '한국어';
      for (const key of ['duration','concept','structure','fluency','memo']) record[key] = '';
      record.completed = false;
      const row = byId('student-' + index);
      for (const key of ['language','duration','concept','structure','fluency','memo']) {
        const field = row.querySelector('.' + key + ' select, .' + key + ' input');
        field.value = record[key];
        field.dispatchEvent(new Event('input'));
      }
      updateCount();
      byId('status').textContent = '점수를 삭제했습니다.';
      showResults();
    };
    actions.append(score,edit,remove);
    item.append(person,actions);
    list.append(item);
  });
  byId('resultSummary').textContent = '입력 완료 ' + ranked.length + ' / ' + records.length + '명 · 총점 높은 순';
  byId('resultEmpty').hidden = ranked.length > 0;
  byId('entryPanel').hidden = true;
  byId('resultPanel').hidden = false;
  byId('resultTitle').focus();
}
byId('showResults').onclick = showResults;
byId('backToEntry').onclick = () => showEntry();
function csvCell(value) {
  const raw = String(value);
  const safe = /^[\s]*[=+\-@]|^[\r\n\t]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"','""') + '"';
}
byId('csv').onclick = () => {
  const lines = [['순번','이름','학번','언어','실측 시간','개념(35)','근거·구성(25)','유창성(30)','시간(10)','합계(100)','메모','입력 상태']];
  records.forEach((row,index) => {
    const {time,total} = results(row);
    lines.push([index+1,row.name,row.studentId,row.language,row.duration,row.concept,row.structure,row.fluency,time,total,row.memo,row.completed ? '완료' : '미완료']);
  });
  const blob = new Blob(['\uFEFF',lines.map(line => line.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = '경영학원론_발표채점_20261210.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};

let selectedStudent = 0;
let startedAt = null;
let audioContext;
let alarmPlayed = false;
let twoMinuteCuePlayed = false;
let lastOverdueCue = 0;

function prepareAlarm() {
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
  } catch {
    // Timing and scoring remain available when the browser cannot play audio.
  }
}

function playDeadlineAlarm(elapsedMs) {
  if (alarmPlayed || elapsedMs < 180_000) return;
  alarmPlayed = true;
  if (!audioContext || audioContext.state !== 'running') return;
  const firstNote = audioContext.currentTime + 0.04;
  const notes = [64, 67, 72];
  for (const repeatDelay of [0, 1.15, 2.30]) {
    notes.forEach((note, index) => {
      const start = firstNote + repeatDelay + index * 0.235;
      const end = start + 0.48;
      const frequency = 440 * 2 ** ((note - 69) / 12);
      for (const [harmonic, level, decay] of [[1, 1, 4], [2, 0.27, 9], [3, 0.13, 13]]) {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.frequency.value = frequency * harmonic;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.32 * level, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.32 * level * Math.exp(-decay * 0.43), end - 0.05);
        gain.gain.linearRampToValueAtTime(0, end);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start(start);
        oscillator.stop(end);
      }
    });
  }
}

function playTimeCue(frequencies, length) {
  if (!audioContext || audioContext.state !== 'running') return;
  const cueStart = audioContext.currentTime + 0.02;
  frequencies.forEach((frequency,index) => {
    const start = cueStart + index * (length + 0.06);
    const tone = audioContext.createOscillator();
    const gain = audioContext.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0,start);
    gain.gain.linearRampToValueAtTime(0.21,start + 0.02);
    gain.gain.linearRampToValueAtTime(0,start + length);
    tone.connect(gain);
    gain.connect(audioContext.destination);
    tone.start(start);
    tone.stop(start + length);
  });
}
function updateTimeCues(elapsedMs) {
  if (!twoMinuteCuePlayed && elapsedMs >= 120_000) {
    twoMinuteCuePlayed = true;
    if (elapsedMs < 180_000) playTimeCue([740, 988], 0.14);
  }
  playDeadlineAlarm(elapsedMs);
  const overdue = Math.floor((elapsedMs - 180_000) / 10_000);
  if (overdue > lastOverdueCue) {
    lastOverdueCue = overdue;
    playTimeCue([330], 0.16);
  }
}
function populateStudentPicker() {
  const picker = byId('studentPicker');
  picker.replaceChildren();
  records.forEach((record,index) => {
    picker.add(new Option((index + 1) + '번 ' + record.name + ' · ' + record.studentId, String(index)));
  });
}
function selectStudent(index, focusRow = false) {
  if (startedAt !== null || !records[index]) return;
  selectedStudent = index;
  byId('studentPicker').value = String(index);
  records.forEach((_,position) => { byId('student-' + position).hidden = position !== index; });
  byId('presentationClock').textContent = records[index].duration || '0:00';
  if (focusRow) byId('student-' + index).focus();
}
function formatElapsed(ms) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
}
function setTimerControls(running) {
  byId('studentPicker').disabled = running;
  byId('startPresentation').disabled = running;
  byId('stopPresentation').disabled = !running;
  byId('showResults').disabled = running;
}
function clearPresentationTimer() {
  startedAt = null;
  setTimerControls(false);
}
byId('studentPicker').onchange = event => selectStudent(Number(event.target.value));
byId('startPresentation').onclick = () => {
  if (startedAt !== null || !records[selectedStudent]) return;
  prepareAlarm();
  alarmPlayed = false;
  twoMinuteCuePlayed = false;
  lastOverdueCue = 0;
  startedAt = performance.now();
  byId('presentationClock').textContent = '0:00';
  setTimerControls(true);
};
byId('stopPresentation').onclick = () => {
  if (startedAt === null) return;
  const elapsedMs = performance.now() - startedAt;
  playDeadlineAlarm(elapsedMs);
  const elapsed = formatElapsed(elapsedMs);
  clearPresentationTimer();
  const duration = byId('student-' + selectedStudent).querySelector('.duration input');
  duration.value = elapsed;
  duration.dispatchEvent(new Event('input'));
  byId('presentationClock').textContent = elapsed;
};
setInterval(() => {
  if (startedAt === null) return;
  const elapsedMs = performance.now() - startedAt;
  byId('presentationClock').textContent = formatElapsed(elapsedMs);
  updateTimeCues(elapsedMs);
},200);
