// 學習進度。存在瀏覽器的 localStorage，換裝置不會同步——這是刻意的取捨，
// 現階段不值得為了同步去架帳號系統。

const KEY = 'jp-course-progress-v1';

/** 及格門檻。沒到這個分數不算通過，下一課也不會解鎖——
    否則亂按也能一路解鎖，關卡就失去意義了。 */
export const PASS_SCORE = 70;

function read() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY)) || {};
    return { lessons: {}, vocab: {}, srs: {}, plan: null, kana: {},
             exam: null, packs: {}, papers: [], skills: {}, ...s };
  } catch {
    return { lessons: {}, vocab: {}, srs: {}, plan: null, kana: {},
             exam: null, packs: {}, papers: [], skills: {} };
  }
}

function write(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 無痕視窗或封鎖儲存時會失敗，讓學習流程照常進行，只是不留紀錄。
  }
}

export function getLessonState(id) {
  return read().lessons[id] || { done: false, best: 0, attempts: 0 };
}

export function recordAttempt(id, scorePct) {
  const s = read();
  const prev = s.lessons[id] || { done: false, best: 0, attempts: 0 };
  s.lessons[id] = {
    done: prev.done || scorePct >= PASS_SCORE,
    best: Math.max(prev.best, scorePct),
    attempts: prev.attempts + 1,
  };
  write(s);
}

/**
 * 記錄一次作答。
 * @param {boolean} affectSchedule 自由練習傳 false：只記統計，不動複習排程，
 *   否則多練幾次就能把間隔灌到 30 天，排程就失去意義了。
 */
export function recordAnswer(vocabId, correct, affectSchedule = true) {
  if (!vocabId) return;
  const s = read();
  const v = s.vocab[vocabId] || { seen: 0, correct: 0 };
  v.seen += 1;
  if (correct) v.correct += 1;
  s.vocab[vocabId] = v;
  if (affectSchedule) s.srs[vocabId] = schedule(s.srs[vocabId], correct);
  write(s);
}

/** 單字的作答統計：id → { seen, correct }。練習時用來找出常錯的字。 */
export function getVocabStats() {
  return read().vocab;
}

// ── 文法點的作答統計 ──────────────────────────────────────
// 單字答錯有 vocabId 可以記，文法題本來 vocabId 是 null，等於完全沒留紀錄——
// 「我哪個文法常錯」就永遠答不出來。這裡給每種文法題一個 skillId：
//   particle:に   助詞填空，按答案那個助詞分
//   form:te:g1    活用題，按形態＋動詞類別分（I 類的て形跟 II 類的難度差很多）
//   order:L12     排列組句，按課分（一課就是一個句型）
//   group         判斷動詞類別
// 這樣「に 跟 で 老是搞混」「I 類的て形不熟」才會變成看得到的東西。
export function recordSkill(skillId, correct) {
  if (!skillId) return;
  const s = read();
  s.skills = s.skills || {};
  const v = s.skills[skillId] || { seen: 0, correct: 0 };
  v.seen += 1;
  if (correct) v.correct += 1;
  s.skills[skillId] = v;
  write(s);
}

export function getSkillStats() {
  return read().skills || {};
}

// ── 間隔複習 ──────────────────────────────────────────────
// 每個單字放在 0～5 其中一格，答對往上一格、答錯掉回第 0 格。
// 格子越高，下次出現的間隔越長。這是 Leitner 盒的作法，比完整的 SM-2 簡單，
// 但對幾百個單字的規模已經夠用，而且行為好預測、好解釋。
const INTERVALS_DAYS = [0, 1, 3, 7, 14, 30];

/** 本地日期 YYYY-MM-DD。不用 toISOString，那是 UTC，台灣晚上會跳到隔天。 */
function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return localDate(d);
}

function schedule(entry, correct) {
  const box = correct ? Math.min((entry?.box ?? 0) + 1, INTERVALS_DAYS.length - 1) : 0;
  return { box, due: addDays(localDate(), INTERVALS_DAYS[box]) };
}

/**
 * 把單字納入複習（已在排程裡的不動）。
 * 剛通過一課時 daysUntilDue=1，明天開始；補登舊進度時用 0，今天就出現。
 */
export function enrollVocab(vocabIds, daysUntilDue = 1) {
  const s = read();
  for (const id of vocabIds) {
    if (!s.srs[id]) s.srs[id] = { box: 1, due: addDays(localDate(), daysUntilDue) };
  }
  write(s);
}

/** 今天（含逾期）要複習的單字 id */
export function getDueVocabIds() {
  const s = read();
  const today = localDate();
  return Object.entries(s.srs)
    .filter(([, e]) => e.due <= today)
    .sort((a, b) => a[1].box - b[1].box)    // 越不熟的排前面
    .map(([id]) => id);
}

/** 所有已納入複習的單字 id，越不熟的排前面（同格子內隨機） */
export function getEnrolledVocabIds() {
  const s = read();
  return Object.entries(s.srs)
    .map(([id, e]) => ({ id, box: e.box, r: Math.random() }))
    .sort((a, b) => a.box - b.box || a.r - b.r)
    .map((x) => x.id);
}

/** 複習總覽：已納入幾個、今天幾個、下一次是哪天 */
export function getReviewSummary() {
  const s = read();
  const today = localDate();
  const entries = Object.values(s.srs);
  const future = entries.map((e) => e.due).filter((d) => d > today).sort();
  return {
    enrolled: entries.length,
    due: entries.filter((e) => e.due <= today).length,
    nextDue: future[0] || null,
    mastered: entries.filter((e) => e.box >= 4).length,   // 14 天以上才回來的算熟了
  };
}

/** 這一課是否已解鎖：第 1 課永遠開著，其餘要前一課完成 */
export function isUnlocked(lessonId) {
  if (lessonId === 1) return true;
  return getLessonState(lessonId - 1).done;
}

// ── 假名基礎 ──────────────────────────────────────────────
export function getKanaState(sectionId) {
  return read().kana[sectionId] || { best: 0, attempts: 0 };
}

export function recordKanaAttempt(sectionId, scorePct) {
  const s = read();
  const prev = s.kana[sectionId] || { best: 0, attempts: 0 };
  s.kana[sectionId] = { best: Math.max(prev.best, scorePct), attempts: prev.attempts + 1 };
  write(s);
}

// ── 學習計畫（考試目標）──────────────────────────────────
export function getPlan() {
  return read().plan;
}

/** 設定考試日。startDate 記下設定那天，進度是從那天開始算的。 */
export function setPlan(examDate, startDate) {
  const s = read();
  s.plan = { examDate, startDate };
  write(s);
}

// ── 主題單字包 ────────────────────────────────────────────
// 跟課程分開存。單字包沒有前後順序，不解鎖、不擋人，想先背哪個主題就背哪個。
export function getPackState(id) {
  return read().packs?.[id] || { done: false, best: 0, attempts: 0 };
}

export function recordPackAttempt(id, scorePct) {
  const s = read();
  s.packs = s.packs || {};
  const prev = s.packs[id] || { done: false, best: 0, attempts: 0 };
  s.packs[id] = {
    done: prev.done || scorePct >= PASS_SCORE,
    best: Math.max(prev.best, scorePct),
    attempts: prev.attempts + 1,
  };
  write(s);
}

// ── 官方紙本考卷的紀錄 ────────────────────────────────────
// 這個留全部歷史（不像總考只留最後一次）：紙本考卷一份只能考一次，
// 考第二份時要能看出「読解有沒有進步」，那就需要前幾次的紀錄。
export function getPapers() {
  return read().papers || [];
}

export function addPaperResult(rec) {
  const s = read();
  s.papers = [rec, ...(s.papers || [])].slice(0, 20);
  write(s);
}

export function removePaperResult(at) {
  const s = read();
  s.papers = (s.papers || []).filter((r) => r.at !== at);
  write(s);
}

// ── 模擬考 ────────────────────────────────────────────────
// 只留最後一次的成績與錯題。要的是「這次哪裡錯」，不是歷次成績的折線圖；
// 存全部歷史會讓 localStorage 無限長大，而舊考卷的錯題早就複習過了。
export function getExamResult() {
  return read().exam;
}
export function saveExamResult(rec) {
  const s = read();
  s.exam = rec;
  write(s);
}

export function clearPlan() {
  const s = read();
  s.plan = null;
  write(s);
}

/**
 * 已完成的課數。
 * @param {number[]} [onlyIds] 只數這些課（進度表傳 N5 的課號，
 *   否則上完 N4 會出現「完成 28 / 25 課」這種鬼話）
 */
export function countLessonsDone(onlyIds) {
  const done = read().lessons;
  if (!onlyIds) return Object.values(done).filter((l) => l.done).length;
  return onlyIds.filter((id) => done[id] && done[id].done).length;
}

export function resetAll() {
  try { localStorage.removeItem(KEY); } catch {}
}
