"use strict";
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import { collection, doc, getDocFromServer, getDocsFromServer, getFirestore, runTransaction, serverTimestamp, setDoc } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";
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
  if (!snapshot.exists()) {
    byId('rosterSetup').hidden = false;
    byId('accountMessage').textContent = '교수 계정으로 연결됐습니다.';
    return;
  }
  const roster = snapshot.data().roster;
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
  byId('rosterSetup').hidden = true;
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
  byId('rosterFile').value = '';
  byId('gradingApp').hidden = true;
  byId('gradingWorkspace').hidden = true;
  byId('rosterSetup').hidden = true;
  const authorized = isProfessorUser(user);
  byId('signIn').hidden = authorized;
  if (!authorized) {
    byId('accountMessage').textContent = '학교 교수 계정으로 로그인하세요.';
    return;
  }
  byId('gradingApp').hidden = false;
  byId('accountMessage').textContent = '발표 채점 자료를 불러오는 중입니다.';
  try { await openWorkspace(generation); }
  catch { if (generation === authGeneration) byId('accountMessage').textContent = '채점 자료를 불러오지 못했습니다. 연결과 접근 권한을 확인하세요.'; }
});
byId('saveRoster').onclick = async () => {
  if (!isProfessorUser(auth.currentUser)) return;
  const generation = authGeneration;
  const button = byId('saveRoster');
  const status = byId('setupStatus');
  button.disabled = true;
  try {
    const file = byId('rosterFile').files[0];
    if (!file || file.size > 1000000) throw new Error('명단이 포함된 채점표 HTML을 선택하세요.');
    const match = /^const roster = (.+);$/m.exec(await file.text());
    let roster;
    try { roster = match && JSON.parse(match[1]); } catch {}
    if (!validRoster(roster)) throw new Error('학번 오름차순으로 정렬된 30명 명단을 확인할 수 없습니다.');
    const cleanRoster = roster.map(({ studentId, name }) => ({ studentId, name }));
    if (generation !== authGeneration) return;
    await runTransaction(db, async transaction => {
      if ((await transaction.get(session)).exists()) return;
      transaction.set(session, { roster: cleanRoster, createdAt: serverTimestamp() });
    });
    await openWorkspace(generation);
  } catch (error) {
    if (generation === authGeneration) status.textContent = error.code ? '명단을 등록하지 못했습니다. 연결과 접근 권한을 확인하세요.' : error.message;
  } finally { button.disabled = false; }
};
function results(record) {
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(record.duration.trim());
  const seconds = match ? Number(match[1]) * 60 + Number(match[2]) : null;
  const time = seconds === null ? '' : seconds >= 120 && seconds <= 180 ? 10 : 0;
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
  let time, total;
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
    if (key === 'memo') input.maxLength = 1000;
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
    row.append(wrapper);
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
  actions.append(complete,feedback);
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
function showResults() {
  if (startedAt !== null) return;
  const list = byId('resultList');
  list.replaceChildren();
  let completed = 0;
  records.forEach((record,index) => {
    if (!record.completed) return;
    completed++;
    const item = document.createElement('li');
    const person = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = (index + 1) + '번 ' + record.name;
    const details = document.createElement('p');
    details.textContent = record.studentId + ' · ' + record.language + ' · ' + record.duration;
    person.append(title,details);
    const actions = document.createElement('div');
    actions.className = 'result-actions';
    const score = document.createElement('strong');
    score.textContent = results(record).total + '점';
    const edit = document.createElement('button');
    edit.textContent = '수정';
    edit.setAttribute('aria-label',(index + 1) + '번 점수 수정');
    edit.onclick = () => showEntry(index);
    actions.append(score,edit);
    item.append(person,actions);
    list.append(item);
  });
  byId('resultSummary').textContent = '입력 완료 ' + completed + ' / ' + records.length + '명';
  byId('resultEmpty').hidden = completed > 0;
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
  startedAt = performance.now();
  byId('presentationClock').textContent = '0:00';
  setTimerControls(true);
};
byId('stopPresentation').onclick = () => {
  if (startedAt === null) return;
  const elapsed = formatElapsed(performance.now() - startedAt);
  clearPresentationTimer();
  const duration = byId('student-' + selectedStudent).querySelector('.duration input');
  duration.value = elapsed;
  duration.dispatchEvent(new Event('input'));
  byId('presentationClock').textContent = elapsed;
};
setInterval(() => {
  if (startedAt !== null) byId('presentationClock').textContent = formatElapsed(performance.now() - startedAt);
},200);
