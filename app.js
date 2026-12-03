'use strict';
const STATES = [['todo', '시작 전'], ['doing', '진행중'], ['done', '1회독'], ['review', '재복습']];
const STROKES = ['M3 3.5H17', 'M10 3.5V17', 'M10 10H15.5', 'M5.5 9V17', 'M2 17H18'];
const SVG = 'http://www.w3.org/2000/svg';
const $ = s => document.querySelector(s);

let store = null;
let subjects = [], cards = [];
let filter = null;      // null: 전체, 'done': 완료 탭, 그 밖에는 섹션 id
let fresh = null;       // 방금 회독이 늘어난 카드. 새 획을 한 번만 그린다.
let editing = null;     // 열려 있는 창이 고치는 대상의 id
let dragging = false;

const byOrder = (a, b) => a.order - b.order;
const findCard = id => cards.find(c => c.id === id);
const laneCards = (subjectId, state) => cards.filter(c => c.subjectId === subjectId && c.state === state && !c.doneAt);
const endOrder = list => list.length ? list[list.length - 1].order + 1 : 0;
const updateCard = (id, data) => store.commit([{ type: 'update', col: 'cards', id, data }]);

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

/* 화면 전환과 알림 */

function showScreen(id) {
  for (const s of ['loading', 'login', 'app']) $('#' + s).hidden = s !== id;
}
let toastTimer;
function closeToast() {
  clearTimeout(toastTimer);
  $('.toast')?.remove();
}
function showToast(text, undo) {
  closeToast();
  const toast = el('div', { className: 'toast' }, el('span', { textContent: text }));
  if (undo) toast.append(el('button', { textContent: '취소', onclick: () => { closeToast(); undo(); } }));
  toast.setAttribute('role', 'status');
  document.body.append(toast);
  toastTimer = setTimeout(closeToast, 6000);
}

/* 카드 동작 */

function move(id, subjectId, state, beforeId) {
  const c = findCard(id);
  if (!c || beforeId === id) return;
  const lane = laneCards(subjectId, state).filter(x => x.id !== id);
  const at = lane.findIndex(x => x.id === beforeId);
  let order = endOrder(lane);
  if (at === 0) order = lane[0].order - 1;
  else if (at > 0) order = (lane[at - 1].order + lane[at].order) / 2;
  const data = { subjectId, state, order };
  if ((state === 'done' || state === 'review') && !c.count) { data.count = 1; fresh = id; }
  updateCard(id, data);
}
function addRound(c) {
  fresh = c.id;
  const data = { count: c.count + 1 };
  if (c.state !== 'review') Object.assign(data, { state: 'review', order: endOrder(laneCards(c.subjectId, 'review')) });
  updateCard(c.id, data);
}
function setDone(c, done) {
  const before = c.doneAt;
  updateCard(c.id, { doneAt: done ? Date.now() : null });
  showToast(done ? '완료 탭으로 옮겼습니다' : '보드로 되돌렸습니다', () => {
    if (findCard(c.id)) updateCard(c.id, { doneAt: before });
  });
}

/* 그리기 */

function tally(c) {
  const box = el('span', { className: 'tally' });
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', c.count + '회독');
  for (let g = 0; g < Math.ceil(c.count / 5); g++) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    const filled = i => g * 5 + i < c.count;
    // 빈 획을 먼저 그려 채운 획이 위에 오게 한다.
    for (const i of [...STROKES.keys()].sort((a, b) => filled(a) - filled(b))) {
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', STROKES[i]);
      if (!filled(i)) p.setAttribute('class', 'rest');
      else if (g * 5 + i + 1 === c.count && fresh === c.id) p.setAttribute('class', 'fresh');
      svg.append(p);
    }
    box.append(svg);
  }
  box.append(c.count + '회');
  return box;
}
/* 마감일: 'YYYY-MM-DD' 글자로 저장한다. 없으면 null. */

// 아이폰은 달력을 여는 순간 오늘 날짜를 넣으므로, 달력을 닫을 때 저장한다.
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function dueInfo(due) {
  const [y, m, d] = due.split('-').map(Number);
  const now = new Date();
  const left = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
  const date = `${y === now.getFullYear() ? '' : y + '년 '}${m}월 ${d}일`;
  if (left < 0) return { text: `${date} (${-left}일 지남)`, level: 'late' };
  if (left === 0) return { text: '오늘 마감', level: 'late' };
  return { text: `${date} D-${left}`, level: left <= 3 ? 'soon' : '' };
}
function dueButton(c) {
  const info = c.due ? dueInfo(c.due) : null;
  const input = el('input', { type: 'date', className: 'due-input', value: c.due || '', max: '2099-12-31', title: info ? '마감일 바꾸기' : '마감일 정하기' });
  input.setAttribute('aria-label', `${c.title} 마감일`);
  let saved = input.value;
  const save = () => {
    if (input.value === saved || !findCard(c.id)) return;
    if (input.value && input.value < '2000') return; // 연도를 키보드로 치는 중
    saved = input.value;
    updateCard(c.id, { due: saved || null });
  };
  if (!IOS) input.onchange = save;
  input.onblur = save;
  input.onclick = () => { try { input.showPicker(); } catch { /* 지원하지 않는 브라우저는 기본 동작으로 연다 */ } };
  const icon = document.createElementNS(SVG, 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M2.5 3.5h11v10h-11zM2.5 6.8h11M5.3 1.8v3M10.7 1.8v3');
  icon.append(path);
  return el('span', { className: `due ${info ? 'set ' + info.level : ''}` }, icon, info ? info.text : '', input);
}
function cardView(c) {
  const n = el('article', { className: 'card' });
  n.dataset.id = c.id;
  const check = el('button', { className: 'check', textContent: '✓', title: c.doneAt ? '보드로 되돌리기' : '완료', onclick: () => setDone(c, !c.doneAt) });
  check.setAttribute('aria-label', c.title + ' 완료');
  check.setAttribute('aria-pressed', !!c.doneAt);
  const top = el('div', { className: 'card-top' }, check,
    el('button', { className: 'card-title', textContent: c.title, onclick: () => openCard(c.subjectId, c) }));
  const foot = el('div', { className: 'card-foot' });
  if (c.memo) foot.append(el('p', { className: 'memo', title: c.memo }, el('span', { textContent: c.memo })));
  const round = el('span', { className: 'round' });
  if (c.count) { round.append(tally(c)); foot.append(round); }
  n.append(top);
  if (c.doneAt) {
    const date = new Date(c.doneAt);
    const year = date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' };
    foot.append(el('span', { className: 'done-date', textContent: date.toLocaleDateString('ko-KR', { ...year, month: 'long', day: 'numeric' }) + ' 완료' }));
    n.append(foot);
    return n;
  }
  if (c.count && (c.state === 'done' || c.state === 'review')) {
    round.append(el('button', { className: 'plus', textContent: '+1회', title: '한 번 더 봤어요', onclick: () => addRound(c) }));
  }
  const sel = el('select', { className: 'mover', title: '다른 칸으로 옮기기', onchange: () => move(c.id, c.subjectId, sel.value) });
  sel.setAttribute('aria-label', c.title + ' 옮기기');
  for (const [value, label] of STATES) sel.append(el('option', { value, textContent: label, selected: value === c.state }));
  if (c.due) foot.prepend(dueButton(c));
  else top.append(dueButton(c));
  top.append(sel);
  if (foot.childElementCount) n.append(foot);
  n.onpointerdown = e => {
    if (e.button || e.pointerType === 'touch' || e.target.closest('select, .plus, .check, .due')) return;
    startDrag(e, n, c.id);
  };
  return n;
}
function laneView(s, state, label) {
  const list = laneCards(s.id, state);
  const lane = el('section', { className: 'lane' },
    el('div', { className: 'lane-head' }, el('h3', { textContent: label }), el('span', { textContent: list.length })),
    ...list.map(cardView));
  lane.dataset.state = state;
  lane.dataset.subject = s.id;
  if (state === 'todo') lane.append(el('button', { className: 'add', textContent: '카드 추가', onclick: () => openCard(s.id) }));
  else if (!list.length) lane.append(el('p', { className: 'empty', textContent: '카드를 여기로 옮기세요' }));
  return lane;
}
function subjectView(s) {
  const own = cards.filter(c => c.subjectId === s.id);
  const done = own.filter(c => c.doneAt).length;
  return el('section', { className: 'subject' },
    el('div', { className: 'subject-head' },
      el('h2', { textContent: s.name }),
      el('p', { textContent: own.length ? `남은 카드 ${own.length - done}개, 완료 ${done}개` : '첫 카드를 추가해 보세요' }),
      el('button', { className: 'btn quiet', textContent: '섹션 수정', onclick: () => openSubject(s) })),
    el('div', { className: 'lanes' }, ...STATES.map(([state, label]) => laneView(s, state, label))));
}
function doneView() {
  const groups = subjects.map(s => [s, cards.filter(c => c.subjectId === s.id && c.doneAt)]).filter(([, list]) => list.length);
  if (!groups.length) return [el('p', { className: 'empty', textContent: '카드 왼쪽의 동그라미를 누르면 완료한 카드가 여기에 모입니다.' })];
  return groups.map(([s, list]) => el('section', { className: 'subject' },
    el('div', { className: 'subject-head' }, el('h2', { textContent: s.name }), el('p', { textContent: `완료 ${list.length}개` })),
    el('div', { className: 'done-list' }, ...list.sort((a, b) => b.doneAt - a.doneAt).map(cardView))));
}
function emptyView() {
  return el('div', { className: 'start' },
    el('p', { textContent: '아직 섹션이 없습니다. 위의 섹션 추가로 과목을 만들거나, 아래 두 과목으로 시작하세요.' }),
    el('button', { className: 'btn', textContent: '중국어, 미용으로 시작하기', onclick: () => {
      store.commit(['중국어', '미용'].map((name, order) => ({ type: 'set', col: 'subjects', id: store.newId(), data: { name, order } })));
    } }));
}
function render() {
  if (dragging) return; // 끌기가 끝나면 다시 그린다.
  if (filter && filter !== 'done' && !subjects.some(s => s.id === filter)) filter = null;

  // 다시 그려도 키보드 위치를 잃지 않게 한다.
  const active = document.activeElement;
  const focusId = active?.closest?.('.card')?.dataset.id;
  const focusClass = focusId && active.className;
  const focusTab = active?.closest?.('#filters') && [...$('#filters').children].indexOf(active);

  const doneCount = cards.filter(c => c.doneAt && subjects.some(s => s.id === c.subjectId)).length;
  const tabs = [{ id: null, name: '전체' }, ...subjects, { id: 'done', name: `✓ 완료 ${doneCount}` }];
  $('#filters').replaceChildren(...tabs.map(t => {
    const b = el('button', { textContent: t.name, onclick: () => { filter = t.id; render(); } });
    b.setAttribute('aria-pressed', filter === t.id);
    return b;
  }));
  let view;
  if (filter === 'done') view = doneView();
  else if (!subjects.length) view = [emptyView()];
  else view = subjects.filter(s => !filter || s.id === filter).map(subjectView);
  $('#board').replaceChildren(...view);
  fresh = null;

  if (focusId) $(`.card[data-id="${CSS.escape(focusId)}"] .${focusClass}`)?.focus({ preventScroll: true });
  else if (typeof focusTab === 'number') $('#filters').children[focusTab]?.focus();
}

/* 마우스로 5px 이상 움직이면 끌기로 처리한다. 터치는 스크롤과 겹치므로 ⌄ 버튼을 쓴다. */

function startDrag(down, node, id) {
  const box = node.getBoundingClientRect();
  const ctl = new AbortController(), on = { signal: ctl.signal };
  let ghost = null, lane = null;
  const end = () => {
    ctl.abort();
    ghost?.remove();
    node.classList.remove('dragging');
    lane?.classList.remove('over');
    if (dragging) { dragging = false; render(); }
  };
  addEventListener('pointermove', e => {
    if (!ghost) {
      if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 5) return;
      dragging = true;
      ghost = node.cloneNode(true);
      ghost.classList.add('ghost');
      ghost.style.width = box.width + 'px';
      document.body.append(ghost);
      node.classList.add('dragging');
    }
    ghost.style.left = e.clientX - down.clientX + box.left + 'px';
    ghost.style.top = e.clientY - down.clientY + box.top + 'px';
    if (e.clientY < 50) scrollBy(0, -14);
    if (e.clientY > innerHeight - 50) scrollBy(0, 14);
    lane?.classList.remove('over');
    lane = document.elementFromPoint(e.clientX, e.clientY)?.closest('.lane');
    lane?.classList.add('over');
  }, on);
  addEventListener('pointerup', e => {
    let target = null;
    if (ghost) {
      // 끌기를 끝낸 자리에서 카드 수정 창이 열리지 않게 한다.
      const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
      addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', stop, true));
      if (lane) {
        const before = [...lane.querySelectorAll('.card')].find(x => {
          const r = x.getBoundingClientRect();
          return e.clientY < r.top + r.height / 2;
        });
        target = [lane.dataset.subject, lane.dataset.state, before?.dataset.id];
      }
    }
    end();
    if (target) move(id, ...target);
  }, on);
  addEventListener('pointercancel', end, on);
  addEventListener('keydown', e => { if (e.key === 'Escape') end(); }, on);
}

/* 카드와 섹션 수정 창 */

function openCard(subjectId, c) {
  editing = { subjectId, id: c?.id };
  const f = $('#cardForm');
  $('#cardHeading').textContent = c ? '카드 수정' : subjects.find(s => s.id === subjectId).name + ' 카드 추가';
  f.elements.title.value = c ? c.title : '';
  f.elements.memo.value = c ? c.memo : '';
  f.elements.due.value = c?.due || '';
  f.elements.count.value = c ? c.count : 0;
  $('#countField').hidden = !c;
  f.querySelector('[data-delete]').hidden = !c;
  $('#cardDialog').showModal();
}
function openSubject(s) {
  editing = { id: s?.id };
  const f = $('#subjectForm');
  $('#subjectHeading').textContent = s ? '섹션 수정' : '섹션 추가';
  f.elements.name.value = s ? s.name : '';
  f.querySelector('[data-delete]').hidden = !s;
  $('#orderButtons').hidden = !s || subjects.length < 2;
  updateShiftButtons();
  $('#subjectDialog').showModal();
}
function updateShiftButtons() {
  const at = subjects.findIndex(s => s.id === editing.id);
  $('[data-shift="-1"]').disabled = at <= 0;
  $('[data-shift="1"]').disabled = at === subjects.length - 1;
}
$('#cardForm').onsubmit = e => {
  const f = e.target.elements;
  const title = f.title.value.trim(), memo = f.memo.value.trim(), due = f.due.value || null;
  if (!title) { e.preventDefault(); f.title.value = ''; f.title.reportValidity(); return; }
  if (!editing.id) {
    const order = endOrder(laneCards(editing.subjectId, 'todo'));
    store.commit([{ type: 'set', col: 'cards', id: store.newId(), data: { subjectId: editing.subjectId, title, memo, due, state: 'todo', count: 0, order, doneAt: null } }]);
  } else if (findCard(editing.id)) {
    updateCard(editing.id, { title, memo, due, count: Number(f.count.value) || 0 });
  } else showToast('다른 기기에서 삭제된 카드입니다');
};
$('#subjectForm').onsubmit = e => {
  const f = e.target.elements;
  const name = f.name.value.trim();
  if (!name) { e.preventDefault(); f.name.value = ''; f.name.reportValidity(); return; }
  if (!editing.id) {
    filter = null;
    store.commit([{ type: 'set', col: 'subjects', id: store.newId(), data: { name, order: endOrder(subjects) } }]);
  } else if (subjects.some(s => s.id === editing.id)) {
    store.commit([{ type: 'update', col: 'subjects', id: editing.id, data: { name } }]);
  } else showToast('다른 기기에서 삭제된 섹션입니다');
};
$('#cardForm [data-delete]').onclick = () => {
  if (!confirm('이 카드를 삭제할까요? 되돌릴 수 없습니다.')) return;
  $('#cardDialog').close();
  store.commit([{ type: 'delete', col: 'cards', id: editing.id }]);
};
$('#subjectForm [data-delete]').onclick = () => {
  const own = cards.filter(c => c.subjectId === editing.id);
  if (!confirm(`섹션과 카드 ${own.length}개(완료한 카드 포함)를 모두 삭제할까요? 되돌릴 수 없습니다.`)) return;
  $('#subjectDialog').close();
  store.commit([...own.map(c => ({ type: 'delete', col: 'cards', id: c.id })), { type: 'delete', col: 'subjects', id: editing.id }]);
};
document.querySelectorAll('[data-shift]').forEach(b => b.onclick = () => {
  const list = [...subjects], at = list.findIndex(s => s.id === editing.id), to = at + Number(b.dataset.shift);
  if (at < 0 || !list[to]) return;
  [list[at], list[to]] = [list[to], list[at]];
  store.commit(list.map((s, order) => ({ type: 'update', col: 'subjects', id: s.id, data: { order } })));
});
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('#addSubject').onclick = () => openSubject();
$('#clearDue').onclick = () => { $('#cardForm').elements.due.value = ''; };
// 창을 켜 둔 채 날짜가 바뀌어도 남은 날이 맞게 보이도록 돌아올 때 다시 그린다.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('#app').hidden && !document.activeElement?.matches('.due-input')) render();
});

/* 시작: 설정이 있으면 구글 로그인, 없으면 체험 모드 */

function onData(data) {
  subjects = data.subjects.sort(byOrder);
  cards = data.cards.sort(byOrder);
  showScreen('app');
  render();
  if ($('#subjectDialog').open && editing.id) updateShiftButtons();
}
function setNotice(text) {
  $('#notice').textContent = text;
  $('#notice').hidden = !text;
}
function loginMessage(code) {
  return {
    'auth/popup-closed-by-user': '',
    'auth/cancelled-popup-request': '',
    'auth/popup-blocked': '로그인 창이 차단되었습니다. 브라우저에서 이 사이트의 팝업을 허용하고 다시 누르세요.',
    'auth/network-request-failed': '인터넷에 연결되지 않았습니다. 연결을 확인하고 다시 누르세요.',
    'auth/unauthorized-domain': `Firebase의 승인된 도메인에 ${location.hostname} 주소를 추가하세요.`,
    'auth/operation-not-allowed': 'Firebase의 Authentication에서 Google 로그인을 켜세요.',
    'auth/configuration-not-found': 'Firebase의 Authentication에서 Google 로그인을 켜세요.'
  }[code] ?? `로그인하지 못했습니다. 다시 눌러 보세요. (${code})`;
}
async function startWithGoogle() {
  let firebase;
  try {
    firebase = await loadFirebase(firebaseConfig);
  } catch (e) {
    console.error(e);
    showScreen('login');
    $('#enter').disabled = true;
    $('#loginError').textContent = '로그인 기능을 불러오지 못했습니다. 인터넷 연결과 config.js 내용을 확인하고 새로고침하세요.';
    return;
  }
  const closeStore = () => {
    store?.close();
    store = null;
    subjects = []; cards = []; filter = null; dragging = false;
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    closeToast();
    $('#board').replaceChildren();
    $('#filters').replaceChildren();
  };
  const onStoreError = e => {
    console.error(e);
    if (e.code === 'permission-denied') {
      $('#loginError').textContent = '이 계정으로는 카드를 볼 수 없습니다. 다른 계정으로 로그인하거나, Firebase 보안 규칙에 적은 이메일을 확인하세요.';
      firebase.signOut();
    } else if (store && !$('#app').hidden) {
      showToast('저장하지 못했습니다. 새로고침한 뒤 카드를 확인하세요.');
    } else {
      $('#loading p').textContent = `카드를 불러오지 못했습니다. Firestore 데이터베이스를 만들었는지 확인하고 새로고침하세요. (${e.code})`;
    }
  };
  firebase.onUser(user => {
    closeStore();
    if (!user) return showScreen('login');
    $('#loginError').textContent = '';
    showScreen('loading');
    store = firebase.openStore(user.uid, onData, onStoreError);
  });
  $('#enter').onclick = () => {
    $('#loginError').textContent = '';
    firebase.signIn().catch(e => { $('#loginError').textContent = loginMessage(e.code); });
  };
  $('#logout').onclick = () => firebase.signOut();
  const online = () => setNotice(navigator.onLine ? '' : '인터넷이 끊겼습니다. 다시 연결될 때까지 이 창을 닫지 마세요.');
  addEventListener('online', online);
  addEventListener('offline', online);
  online();
}

if (typeof firebaseConfig !== 'undefined' && firebaseConfig.apiKey) startWithGoogle();
else {
  setNotice('체험 모드입니다. 카드는 이 브라우저에만 저장됩니다.');
  $('#logout').hidden = true;
  store = openLocalStore(onData, () => showToast('이 브라우저에 저장할 수 없습니다'));
}
