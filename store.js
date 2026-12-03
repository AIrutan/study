'use strict';
// 저장소 두 가지. 둘 다 commit(ops)로 쓰고, 바뀔 때마다 onData({ subjects, cards })를 부른다.
// op = { type: 'set' | 'update' | 'delete', col: 'subjects' | 'cards', id, data }

function openLocalStore(onData, onError) {
  const KEY = 'study-calendar';
  let db = { subjects: {}, cards: {} };
  const load = () => {
    try { db = JSON.parse(localStorage.getItem(KEY)) || { subjects: {}, cards: {} }; } catch { /* 저장된 값이 없거나 읽을 수 없으면 빈 상태로 시작 */ }
  };
  const emit = () => onData({
    subjects: Object.entries(db.subjects).map(([id, d]) => ({ ...d, id })),
    cards: Object.entries(db.cards).map(([id, d]) => ({ ...d, id }))
  });
  load();
  addEventListener('storage', e => { if (e.key === KEY) { load(); emit(); } });
  emit();
  return {
    newId: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10),
    commit(ops) {
      for (const { type, col, id, data } of ops) {
        if (type === 'delete') delete db[col][id];
        else if (type === 'set') db[col][id] = { ...data };
        else if (db[col][id]) Object.assign(db[col][id], data);
      }
      try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { onError(e); }
      emit();
    },
    close() {}
  };
}

const FIREBASE = 'https://www.gstatic.com/firebasejs/12.6.0/firebase-';

async function loadFirebase(config) {
  const [app, auth, fs] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(`${FIREBASE}${m}.js`)));
  const instance = app.initializeApp(config);
  const session = auth.getAuth(instance);
  const db = fs.getFirestore(instance);
  return {
    onUser: cb => auth.onAuthStateChanged(session, cb),
    signIn() {
      const provider = new auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return auth.signInWithPopup(session, provider);
    },
    signOut: () => auth.signOut(session),
    openStore(uid, onData, onError) {
      const ref = (col, id) => fs.doc(db, 'users', uid, col, id);
      const data = {};
      const stops = ['subjects', 'cards'].map(col => fs.onSnapshot(fs.collection(db, 'users', uid, col), snap => {
        data[col] = snap.docs.map(d => ({ ...d.data(), id: d.id }));
        if (data.subjects && data.cards) onData({ ...data });
      }, onError));
      return {
        newId: () => fs.doc(fs.collection(db, 'users', uid, 'cards')).id,
        commit(ops) {
          const batch = fs.writeBatch(db);
          for (const op of ops) {
            if (op.type === 'delete') batch.delete(ref(op.col, op.id));
            else batch[op.type](ref(op.col, op.id), op.data);
          }
          batch.commit().catch(onError);
        },
        close: () => stops.forEach(stop => stop())
      };
    }
  };
}
