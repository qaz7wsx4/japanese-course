// 練習題產生器。
// 單字題直接由課程資料組合；助詞填空與排列組句則靠 kuromoji 斷詞自動生成，
// 所以課程只要寫例句，題目會自己長出來，不需要手寫題庫。

import { analyze } from './tokenizer.js?v=DEV';
import { vocabUpTo, wordForm, getVocab } from './curriculum.js?v=DEV';
import { conjugate, conjugateAdj, wrongForms, otherForms, masuStem,
         GROUP_LABEL, FORM_LABEL } from './conjugate.js?v=DEV';

const CORE_PARTICLES = ['は', 'が', 'を', 'に', 'で', 'へ', 'と', 'の'];

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const sample = (arr, n) => shuffle(arr).slice(0, n);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/**
 * 產生一份練習。
 * @param {object} lesson 課程資料
 * @param {object} tokenizer kuromoji tokenizer
 */
export function buildQuiz(lesson, tokenizer) {
  const pool = vocabUpTo(lesson.id);
  const current = lesson.vocab;
  const earlier = pool.filter((v) => v.lesson < lesson.id);

  const kanjiWords = current.filter((v) => v.kanji);

  // 中文母語者看到漢字就知道意思，所以單字題的難度要放在「讀音」上：
  // 給漢字不給假名、或只給假名不給漢字。N5 的漢字読み／表記就是這樣考的。
  // 有活用練習的課（第 11 課起），單字題少一點，把位置讓給活用題
  const d = lesson.drill ? 1 : 0;
  const questions = [
    ...sample(kanjiWords, 3 - d).map((v) => readingQ(v, pool)),      // 漢字 → 選讀音
    ...sample(current, 3 - d).map((v) => zh2kanaQ(v, pool)),         // 中文 → 選假名
    ...sample(current, 3 - d).map((v) => kana2zhQ(v, pool)),         // 假名 → 選中文
    ...sample(kanjiWords, 2 - d).map((v) => kana2kanjiQ(v, pool)),   // 假名 → 選漢字
    ...drillQuestions(lesson, pool, 5),                              // 活用（依課程指定的形態）
    ...particleQuestions(lesson, tokenizer, 3 - d),
    ...orderQuestions(lesson, tokenizer, 2),
    // 穿插舊課單字，讓學過的東西持續回來
    ...sample(earlier, Math.min(2, earlier.length)).map((v) => reviewQ(v, pool)),
  ].filter(Boolean);

  return shuffle(questions);
}

// ── 弱點排序 ──────────────────────────────────────────────
// 「常錯的下次多練幾次」要先定義「常錯」。只看錯誤率不行：1/1 錯一次是 100%，
// 但一次什麼都說明不了。所以排序分三層，層內才比分數：
//   第 0 層 錯過的      → 先按錯幾次，再按錯誤率。錯得多又錯得兇的排最前面
//   第 1 層 沒練過的    → 沒資料，但總得練到，排中間
//   第 2 層 練過都對的  → 按練過幾次由少到多，熟的自然沉到最後
export function weaknessOrder(items, idOf, stats) {
  return [...items]
    .map((item) => {
      const st = stats[idOf(item)] || { seen: 0, correct: 0 };
      const wrong = Math.max(0, st.seen - st.correct);
      const tier = wrong > 0 ? 0 : (st.seen === 0 ? 1 : 2);
      // 第 0 層分數越大越前面；第 2 層用 -seen，練得少的先來
      const score = tier === 0 ? wrong + wrong / st.seen : -st.seen;
      return { item, st, wrong, tier, score, r: Math.random() };
    })
    .sort((a, b) => a.tier - b.tier || b.score - a.score || a.r - b.r);
}

/** 錯得越多問越多次，但最多三次——同一個字問四次只會讓人煩，不會記得更牢 */
const repsFor = (wrong) => (wrong >= 4 ? 3 : wrong >= 2 ? 2 : 1);

// 只有最弱的前幾個才重複問。不設上限的話，25 題會被 8～13 個字吃光，
// 其他學過的字整輪都碰不到——那不是加強弱點，是把練習範圍縮掉了。
const BOOST_LIMIT = 8;

/**
 * 單字練習：只出單字題，常錯的字排前面而且會被問好幾次。
 * @param {object[]} words 可以出題的字（已學過的課程單字＋已完成的單字包）
 * @param {Record<string,{seen:number,correct:number}>} stats 單字作答統計
 * @param {number} count 題數
 */
export function buildVocabPractice(words, stats, count = 25) {
  if (words.length < 4) return [];
  const kinds = [readingQ, kana2kanjiQ, kana2zhQ, zh2kanaQ];
  const ranked = weaknessOrder(words, (v) => v.id, stats);
  const out = [];
  const used = new Set();

  // 先照弱點順序發題，最弱的前幾個一次發多題（不同問法）
  for (const [rank, { item: v, wrong }] of ranked.entries()) {
    if (out.length >= count) break;
    const reps = Math.min(rank < BOOST_LIMIT ? repsFor(wrong) : 1, count - out.length);
    const order = shuffle(kinds);
    for (let i = 0; i < reps; i++) {
      const q = order[i % order.length](v, words);
      if (!q) continue;
      const key = v.id + '/' + q.type;
      if (used.has(key)) continue;
      used.add(key);
      q.weak = wrong > 0;             // 作答頁標一下「這題你之前錯過」
      out.push(q);
    }
  }
  return shuffle(out).slice(0, count);
}

/**
 * 文法練習：助詞、排列組句、活用，常錯的文法點排前面。
 * 活用只出課程教過的形態——還沒上到的課不該在練習裡冒出來。
 * @param {object[]} lessons 已通過的課
 * @param {Record<string,{seen:number,correct:number}>} skillStats 文法點作答統計
 */
export function buildGrammarPractice(lessons, tokenizer, skillStats, count = 25) {
  if (!lessons.length) return [];
  const maxLesson = Math.max(...lessons.map((l) => l.id));
  const pool = vocabUpTo(maxLesson);
  const taughtForms = [...new Set(lessons.map((l) => l.drill).filter((d) => d && d !== 'group'))];

  // 先把所有可能的題目都生出來，再按弱點挑——不先生出來就沒辦法知道
  // 哪些文法點有題可出
  // 分桶出題，比例照官方考卷：もんだい1（16題）幾乎整個大問在考「這個句型要配
  // 哪個形」，純助詞題只有兩三題；もんだい2（5題）是排列。以前全部丟進同一個池子
  // 隨機抽，結果句型題被助詞題和排列題稀釋成四題——練不到考最多的東西。
  const buckets = {
    pattern:  [...patternQuestions(lessons, pool, 30),
               ...adjConnectQuestions(lessons, pool, 8),
               ...guraiQuestions(lessons, 3),
               ...collocationQuestions(lessons, 8),
               ...transitivityQuestions(lessons, 6)],
    particle: lessons.flatMap((L) => particleQuestions(L, tokenizer, 3)),
    order:    lessons.flatMap((L) => orderQuestions(L, tokenizer, 2)),
    drill:    [],
  };
  const verbs = pool.filter((v) => v.group);
  if (verbs.length >= 4) {
    // 活用形已經累積到十二種，平均分配的話最新最難的（ば・受身・使役）
    // 一輪抽不到一題——而那正是現在該練的。照課號加權：新學的多給候選。
    for (const form of taughtForms) {
      const fresh = (FORM_LESSON[form] ?? 0) >= maxLesson - 2;
      buckets.drill.push(...drillQuestions({ drill: form, grammar: [] }, pool, fresh ? 12 : 4));
    }
    if (lessons.some((l) => l.drill === 'group')) {
      buckets.drill.push(...drillQuestions({ drill: 'group', grammar: [] }, pool, 4));
    }
  }
  const cands = Object.values(buckets).flat();
  if (!cands.length) return [];

  // 同一個文法點最多四題：に 錯很多次也不該讓整輪二十五題都是 に
  const MAX_PER_SKILL = 4;
  // 配額（以 25 題為基準，再按實際題數等比縮放）。桶子不夠的，缺額讓別的桶補。
  const QUOTA = { pattern: 0.52, order: 0.20, particle: 0.12, drill: 0.16 };

  const perSkill = new Map();
  const out = [];
  const take = (list, limit) => {
    for (const { item: q, wrong } of weaknessOrder(list, (x) => x.skillId || x.type, skillStats)) {
      if (limit <= 0 || out.length >= count) break;
      const k = q.skillId || q.type;
      const n = perSkill.get(k) || 0;
      if (n >= MAX_PER_SKILL) continue;
      perSkill.set(k, n + 1);
      q.weak = wrong > 0;
      out.push(q);
      limit--;
    }
  };
  for (const [name, share] of Object.entries(QUOTA)) {
    take(buckets[name], Math.round(count * share));
  }
  take(cands.filter((q) => !out.includes(q)), count - out.length);   // 補滿
  return shuffle(out);
}

/**
 * 常錯清單，給練習卡顯示。
 * @returns {{id:string,label:string,wrong:number,seen:number}[]} 最多 n 筆
 */
export function topMistakes(entries, n = 3) {
  return entries
    .map(({ id, label, st }) => ({ id, label, wrong: Math.max(0, st.seen - st.correct), seen: st.seen }))
    .filter((x) => x.wrong > 0)
    .sort((a, b) => b.wrong - a.wrong || b.wrong / b.seen - a.wrong / a.seen)
    .slice(0, n);
}

/**
 * 產生一份主題單字包的練習。
 * 干擾選項只從同一個包裡挑——同主題的詞（爸爸／媽媽／哥哥）才有鑑別力，
 * 拿冰箱當「爸爸」的干擾項等於送分。
 * @param {object[]} words 這個包的單字
 * @param {number} max 這一輪最多幾題
 */
export function buildPackQuiz(words, max = 20) {
  if (words.length < 4) return [];            // 選項湊不滿四個
  const kinds = [readingQ, kana2kanjiQ, kana2zhQ, zh2kanaQ];
  const out = [...packDrillQuestions(words, 5)];
  const used = new Set();                     // 同一個字不要用同一種問法問兩次
  // 每個字先各問一次，還沒滿就換一種問法再跑一輪
  for (let round = 0; round < kinds.length && out.length < max; round++) {
    for (const [i, v] of shuffle(words).entries()) {
      if (out.length >= max) break;
      const q = kinds[(i + round) % kinds.length](v, words);
      if (!q) continue;
      const key = v.id + '/' + q.type;
      if (used.has(key)) continue;
      used.add(key);
      out.push(q);
    }
  }
  return shuffle(out).slice(0, max);
}

/**
 * 單字包裡的動詞也要練活用，只背ます形等於只學了一半。
 * 只出 て形／た形／ない形／辞書形——可能形與意向形套在自動詞上
 * 會生出「見えられます」「咲けます」這種機械上正確、意思上不通的形，
 * 那是課程用 lesson.drill 指定形態才能避開的，單字包沒有那個資訊。
 */
// 活用題的干擾項：套錯規則的形 + 真的存在的別的形，兩種混著放。
//
// 只用 wrongForms 的話，三個干擾項都是不存在的字串（×食べって、×食べんで、
// ×食べりて）。不知道規則的人光靠「這看起來不像字」就能砍到剩一個，
// 答對了卻什麼都不會——那量到的是語感，不是規則。
// 至少塞一個真的存在的形進去，刪去法就失效。
function mixedDistractors(v, form) {
  const masu = v.kanji || v.kana;
  const rule = wrongForms(v, form).slice(0, 2);
  // ます形本身不當選項：題目已經把它印在上面，沒有人會選「原封不動」
  const real = sample(otherForms(v, form).filter((x) => x !== masu), Math.max(1, 3 - rule.length));
  return [...new Set([...rule, ...real])].slice(0, 3);
}

function packDrillQuestions(words, want) {
  const SAFE_FORMS = ['te', 'ta', 'nai', 'dict'];
  // noForce 的動詞（開きます＝あきます／ひらきます）不出活用題：
  // 題目會用 jp() 標假名，而它的讀音正是我們刻意不去覆寫的那個。
  const verbs = words.filter((v) => v.group && !v.noForce);
  if (verbs.length < 4) return [];
  const out = [];
  for (const [i, v] of sample(verbs, want).entries()) {
    const form = SAFE_FORMS[i % SAFE_FORMS.length];
    const correct = conjugate(v)[form].kanji;
    const wrongs = mixedDistractors(v, form);
    if (wrongs.length < 3) continue;
    const opts = shuffle([correct, ...wrongs]);
    out.push({
      type: 'drill-' + form, title: `把它變成${FORM_LABEL[form]}`,
      skillId: `form:${form}:g${v.group}`,
      promptJp: v.kanji || v.kana, choices: opts, answer: opts.indexOf(correct),
      choiceKind: 'kanji', vocabId: null,      // 活用答錯不代表忘了單字，不動複習排程
    });
  }
  return out;
}

/**
 * 產生一份複習。
 * @param {string[]} dueIds 今天要複習的單字 id（已依不熟程度排序）
 * @param {object[]} passedLessons 已通過的課，用來抽句型題與干擾選項
 * @param {object[]} extraPool 額外的干擾選項來源（已完成的主題單字包）。
 *        包裡的字不在課程單字表裡，不加進來的話，「おかあさん」的干擾項
 *        只能從課程單字挑，同主題的詞（おとうさん／おにいさん）反而選不到。
 * @param {number} maxWords 一次最多幾個字。到期複習用 20（寧可明天再來），
 *        自由練習用 25（想練多少是自己的事，不影響排程）。
 */
export function buildReview(dueIds, passedLessons, tokenizer, extraPool = [], maxWords = 20) {
  const words = dueIds.slice(0, maxWords).map(getVocab).filter(Boolean);
  if (!words.length) return [];

  const maxLesson = Math.max(...passedLessons.map((l) => l.id), 1);
  const pool = [...vocabUpTo(maxLesson), ...extraPool];

  // 幾種方向輪流問，避免只會「看得懂」不會「想得起來」
  const wordQs = words.map((v, i) => reviewQ(v, pool, i));

  // 穿插幾題句型，讓文法也一起回來
  const sentenceQs = [];
  for (const L of shuffle(passedLessons)) {
    if (sentenceQs.length >= 3) break;
    sentenceQs.push(...particleQuestions(L, tokenizer, 1), ...orderQuestions(L, tokenizer, 1));
  }

  return shuffle([...wordQs, ...sentenceQs.slice(0, 3)].filter(Boolean));
}

// ── 單字題 ──────────────────────────────────────────────
// 每題結構：
//   promptKind: 'text' | 'kanji' | 'kana'   題目怎麼呈現（kanji/kana 都不標假名）
//   choiceKind: 'text' | 'kana' | 'kanji'   選項怎麼呈現
// 干擾選項盡量挑「像」的：假名長度相近、或共用同一個漢字，不然一眼就能刪掉。

/** 從 pool 挑 n 個干擾項，依 score 越小越優先（相似度），同分隨機 */
function distractors(v, pool, n, score) {
  const cands = pool.filter((x) => x.id !== v.id && x.zh !== v.zh && x.kana !== v.kana);
  return shuffle(cands)
    .map((x) => ({ x, s: score(x) }))
    .sort((a, b) => a.s - b.s)
    .slice(0, n)
    .map((o) => o.x);
}

const lenDiff = (v) => (x) => Math.abs(x.kana.length - v.kana.length);
const sharesKanji = (v) => (x) => (x.kanji && [...x.kanji].some((c) => v.kanji.includes(c)) ? 0 : 1);

function build(v, choicesArr, fields) {
  const choices = shuffle(choicesArr);
  return { ...fields, answer: choices.findIndex((c) => c.id === v.id), vocabId: v.id, _choices: choices };
}

/** 漢字 → 選讀音（N5 漢字読み） */
function readingQ(v, pool, isReview = false) {
  if (!v.kanji) return kana2zhQ(v, pool, isReview);
  const ds = distractors(v, pool, 3, lenDiff(v));
  if (ds.length < 3) return null;
  const q = build(v, [v, ...ds], {
    type: 'reading', isReview,
    title: (isReview ? '複習：' : '') + '這個字怎麼唸？',
    promptKind: 'kanji', prompt: v.kanji,
    choiceKind: 'kana',
  });
  q.choices = q._choices.map((c) => c.kana);
  return q;
}

/** 假名 → 選中文（拿掉漢字，逼你靠聲音認字） */
function kana2zhQ(v, pool, isReview = false) {
  const ds = distractors(v, pool, 3, () => 0);
  if (ds.length < 3) return null;
  const q = build(v, [v, ...ds], {
    type: 'kana2zh', isReview,
    title: (isReview ? '複習：' : '') + '這個詞是什麼意思？',
    promptKind: 'kana', prompt: v.kana,
    choiceKind: 'text',
  });
  q.choices = q._choices.map((c) => c.zh);
  return q;
}

/** 中文 → 選假名（選項不給漢字，不能靠字形比對） */
function zh2kanaQ(v, pool, isReview = false) {
  const ds = distractors(v, pool, 3, lenDiff(v));
  if (ds.length < 3) return null;
  const q = build(v, [v, ...ds], {
    type: 'zh2kana', isReview,
    title: (isReview ? '複習：' : '') + '「' + v.zh + '」的日文怎麼唸？',
    promptKind: 'text', prompt: null,
    choiceKind: 'kana',
  });
  q.choices = q._choices.map((c) => c.kana);
  return q;
}

/** 假名 → 選漢字（N5 表記），干擾項優先挑共用漢字的 */
function kana2kanjiQ(v, pool, isReview = false) {
  if (!v.kanji) return zh2kanaQ(v, pool, isReview);
  const ds = distractors(v, pool.filter((x) => x.kanji), 3, sharesKanji(v));
  if (ds.length < 3) return null;
  const q = build(v, [v, ...ds], {
    type: 'kana2kanji', isReview,
    title: (isReview ? '複習：' : '') + '「' + v.kana + '」的漢字是哪一個？',
    promptKind: 'text', prompt: null,
    choiceKind: 'kanji',
  });
  q.choices = q._choices.map((c) => c.kanji);
  return q;
}

/** 複習用：幾種方向輪著出 */
function reviewQ(v, pool, i = Math.floor(Math.random() * 3)) {
  const kind = i % 3;
  if (kind === 0) return readingQ(v, pool, true);
  if (kind === 1) return kana2zhQ(v, pool, true);
  return zh2kanaQ(v, pool, true);
}

/**
 * 聽力練習。
 * @param {object[]} words 可出題的單字（已學過的）
 * @param {object[]} passedLessons 已通過的課，用來抽句子題
 */
export function buildListeningQuiz(words, passedLessons, count = 12) {
  if (!words.length) return [];
  const pool = words;

  // 單字題念假名不念漢字：我們有權威的讀音，TTS 讀漢字可能讀成另一個音
  // （日本人 會被念成 にっぽんじん，跟課程教的不一致）。
  const wordQs = sample(pool, Math.ceil(count * 0.7)).map((v, i) =>
    i % 2 === 0 ? listen2zh(v, pool) : listen2kana(v, pool)
  );

  // 句子題念原句（含漢字）：TTS 處理正常日文比處理純假名串自然得多，
  // 斷句也才會對。代價是少數詞可能讀成另一個合法讀音，聽力上可以接受。
  const sentQs = [];
  for (const L of shuffle(passedLessons)) {
    if (sentQs.length >= Math.floor(count * 0.3)) break;
    const exs = shuffle(L.grammar.flatMap((g) => g.examples).filter((ex) => !ex.noQuiz));
    for (const ex of exs.slice(0, 1)) {
      const others = shuffle(
        passedLessons.flatMap((x) => x.grammar.flatMap((g) => g.examples))
          .filter((e) => !e.noQuiz && e.zh !== ex.zh)
      ).slice(0, 3);
      if (others.length < 3) continue;
      const opts = shuffle([ex, ...others]);
      sentQs.push({
        type: 'listen-sentence', title: '這句話的意思是？',
        audio: ex.jp, revealJp: ex.jp,
        choices: opts.map((o) => o.zh), answer: opts.indexOf(ex),
        choiceKind: 'text', vocabId: null,
      });
    }
  }

  return shuffle([...wordQs, ...sentQs].filter(Boolean)).slice(0, count);
}

function listen2zh(v, pool) {
  const ds = distractors(v, pool, 3, () => 0);
  if (ds.length < 3) return null;
  const opts = shuffle([v, ...ds]);
  return {
    type: 'listen2zh', title: '聽到的詞是什麼意思？',
    audio: v.kana, revealJp: wordForm(v),
    choices: opts.map((c) => c.zh), answer: opts.indexOf(v),
    choiceKind: 'text', vocabId: v.id,
  };
}

function listen2kana(v, pool) {
  const ds = distractors(v, pool, 3, lenDiff(v));
  if (ds.length < 3) return null;
  const opts = shuffle([v, ...ds]);
  return {
    type: 'listen2kana', title: '聽到的是哪一個？',
    audio: v.kana, revealJp: wordForm(v),
    choices: opts.map((c) => c.kana), answer: opts.indexOf(v),
    choiceKind: 'kana', vocabId: v.id,
  };
}

// ── 活用題 ──────────────────────────────────────────────
// lesson.drill 指定要練哪個形態：group / te / nai / dict / ta。
// 對象是到這一課為止所有標了組別的動詞，所以舊動詞也會回來練變化。
// 干擾項由 wrongForms 產生——套錯規則的形態，是學習者真的會犯的錯。
// 受身形只對「有人當動作者」的動詞成立。あります・います・わかります 這些
// 硬變出來的 ×あられます 根本不是詞，所以受身活用題只從白名單抽。
const PASSIVE_OK = new Set([
  'よみます', 'かきます', 'つくります', 'たべます', 'のみます', 'みます', 'ききます',
  'つかいます', 'おしえます', 'うります', 'とります', 'はこびます', 'おくります',
  'よびます', 'ほめます', 'しかります', 'わらいます', 'ぬすみます', 'たのみます',
  'ふみます', 'さそいます', 'ちゅういします', 'しょうたいします', 'あんないします',
  'はつめいします', 'ゆにゅうします', 'ゆしゅつします', 'おこします', 'なきます',
  'ふります', 'たてます', 'ひらきます', 'こわします', 'すてます',
]);

// 使役形要「做得了主的動作」。×あらせます、×わからせます 不是人話，
// 所以跟受身一樣走白名單。可以被叫去做的自動詞（行く・休む・立つ）也算。
const CAUSATIVE_OK = new Set([
  'よみます', 'かきます', 'つくります', 'たべます', 'のみます', 'みます', 'ききます',
  'つかいます', 'おしえます', 'うります', 'とります', 'はこびます', 'おくります',
  'よびます', 'たのみます', 'さそいます', 'しらべます', 'すてます', 'たてます',
  'いきます', 'きます', 'かえります', 'やすみます', 'たちます', 'すわります',
  'まちます', 'はたらきます', 'あるきます', 'およぎます', 'あそびます', 'ならいます',
  'なきます', 'わらいます', 'べんきょうします', 'そうじします', 'ざんぎょうします',
  'しゅっちょうします', 'せんたくします', 'あんないします', 'てつだいます',
]);

const DRILL_WHITELIST = { pass: PASSIVE_OK, caus: CAUSATIVE_OK };

function drillQuestions(lesson, pool, want) {
  if (!lesson.drill) return [];
  const allow = DRILL_WHITELIST[lesson.drill];
  // noForce 的動詞不出活用題：題目只印漢字，「降ります」看不出是 ふる 還是 おりる
  const verbs = pool.filter(
    (v) => v.group && !v.noForce && (!allow || allow.has(v.kana))
  );
  const out = [];
  for (const v of sample(verbs, want)) {
    const shown = v.kanji || v.kana;
    if (lesson.drill === 'group') {
      out.push({
        type: 'drill-group', skillId: 'group', title: '這個動詞是哪一類？',
        promptJp: shown, choices: [1, 2, 3].map((g) => GROUP_LABEL[g]), answer: v.group - 1,
        choiceKind: 'text', vocabId: null,
      });
      continue;
    }
    const form = lesson.drill;
    const correct = conjugate(v)[form].kanji;
    const wrongs = mixedDistractors(v, form);
    if (wrongs.length < 3) continue;
    const opts = shuffle([correct, ...wrongs]);
    out.push({
      type: 'drill-' + form, skillId: `form:${form}:g${v.group}`,
      title: `把它變成${FORM_LABEL[form]}`,
      promptJp: shown, choices: opts, answer: opts.indexOf(correct),
      choiceKind: 'kanji', vocabId: null,        // 活用對錯不代表忘了單字，不動複習排程
    });
  }
  return out;
}

// ── 助詞填空（從例句自動生成）──────────────────────────
function particleQuestions(lesson, tokenizer, want) {
  const out = [];
  const examples = shuffle(lesson.grammar.flatMap((g) => g.examples).filter((ex) => !ex.noQuiz));

  for (const ex of examples) {
    if (out.length >= want) break;
    const toks = analyze(tokenizer, ex.jp)[0] || [];
    const spots = toks
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => t.pos === 'particle' && CORE_PARTICLES.includes(t.surface));
    if (!spots.length) continue;

    const spot = pick(spots);
    const answerParticle = spot.t.surface;
    const distractors = sample(CORE_PARTICLES.filter((p) => p !== answerParticle), 3);
    const choices = shuffle([answerParticle, ...distractors]);

    out.push({
      type: 'particle',
      skillId: `particle:${answerParticle}`,
      title: '填入正確的助詞',
      // 用 ○ 當空格，避免底線在日文字體裡對不齊
      jp: toks.map((t, i) => (i === spot.i ? '○' : t.surface)).join(''),
      zh: ex.zh,
      choices,
      answer: choices.indexOf(answerParticle),
      vocabId: null,
    });
  }
  return out;
}

// ── 排列組句（從例句自動生成）──────────────────────────
function orderQuestions(lesson, tokenizer, want) {
  const out = [];
  const examples = shuffle(lesson.grammar.flatMap((g) => g.examples).filter((ex) => !ex.noQuiz));

  for (const ex of examples) {
    if (out.length >= want) break;
    const toks = (analyze(tokenizer, ex.jp)[0] || []).filter((t) => t.pos !== 'symbol');
    if (toks.length < 3 || toks.length > 7) continue;   // 太短沒挑戰、太長太痛苦

    const correct = toks.map((t) => t.surface);
    let order = shuffle(correct.map((_, i) => i));
    if (order.every((v, i) => v === i)) order = order.reverse();   // 別剛好洗成原順序

    out.push({
      type: 'order',
      skillId: `order:L${lesson.id}`,
      title: '把句子排成正確的順序',
      zh: ex.zh,
      // 帶整個 token 而不只是字串：詞塊要用「在句子裡」的讀音來畫，
      // 單獨拿「人」去重新斷詞會變成 ひと，但在 台湾人 裡是 じん。
      choices: order.map((i) => toks[i]),
      solution: correct,             // 正確順序，作答時比對組出來的句子
      vocabId: null,
    });
  }
  return out;
}

// ── 句型辨識：給句型，自己判斷要填哪個形 ──────────────────
//
// 這是官方もんだい1（文の文法1・文法形式の判断）的主要題型，
// 也是這個 APP 以前完全沒有的題型。
//
// 活用題問「把 食べます 變成た形」——已經告訴你答案是哪個形，
// 你只要會變。真題問「（　）ことが ありますか」——句型在那裡，
// 你得自己推出它要配た形。會變形 ≠ 知道什麼時候用，要分開練。
//
// 干擾項一律用 otherForms：同一個動詞真的存在的其他形。
// 用 wrongForms（×食べりて）的話三個選項都不是字，刪去法就能過關。
const PATTERNS = [
  { form: 'dict', tail: 'んです',       lesson: 32, label: '〜んです' },
  { form: 'ta',   tail: 'んです',       lesson: 32, label: '〜んです' },
  { form: 'nai',  tail: 'んです',       lesson: 32, label: '〜んです' },
  { form: 'dict', tail: 'んですか',     lesson: 32, label: '〜んです' },
  { form: 'nai',  tail: 'んですか',     lesson: 32, label: '〜んです' },
  { form: 'nakereba', tail: 'なりません', lesson: 34, label: '〜なければなりません' },
  { form: 'ba',   tail: '、',           lesson: 34, label: '〜ば（条件形）' },
  { form: 'te',   tail: 'ください',       lesson: 12, label: '〜てください' },
  { form: 'te',   tail: 'はいけません',   lesson: 13, label: '〜てはいけません' },
  { form: 'te',   tail: 'もいいですか',   lesson: 13, label: '〜てもいいです' },
  { form: 'te',   tail: 'もいいです',     lesson: 13, label: '〜てもいいです' },
  { form: 'te',   tail: 'います',         lesson: 13, label: '〜ています' },
  { form: 'te',   tail: 'いました',       lesson: 13, label: '〜ています' },
  { form: 'te',   tail: 'いません',       lesson: 13, label: '〜ています' },
  { form: 'te',   tail: 'しまいました',   lesson: 29, label: '〜てしまいます' },
  { form: 'te',   tail: 'しまいます',     lesson: 29, label: '〜てしまいます' },
  { form: 'te',   tail: 'おきます',       lesson: 29, label: '〜ておきます' },
  { form: 'te',   tail: 'おきました',     lesson: 29, label: '〜ておきます' },
  { form: 'te',   tail: 'みます',         lesson: 29, label: '〜てみます' },
  { form: 'te',   tail: 'みました',       lesson: 29, label: '〜てみます' },
  { form: 'te',   tail: 'あげます',       lesson: 30, label: '〜てあげます' },
  { form: 'te',   tail: 'あげました',     lesson: 30, label: '〜てあげます' },
  { form: 'te',   tail: 'もらいます',     lesson: 30, label: '〜てもらいます' },
  { form: 'te',   tail: 'もらいました',   lesson: 30, label: '〜てもらいます' },
  { form: 'te',   tail: 'くれます',       lesson: 30, label: '〜てくれます' },
  { form: 'te',   tail: 'くれました',     lesson: 30, label: '〜てくれます' },
  { form: 'ta',   tail: 'ことがありますか', lesson: 16, label: '〜たことがあります' },
  { form: 'ta',   tail: 'ことがあります', lesson: 16, label: '〜たことがあります' },
  { form: 'ta',   tail: 'ほうがいいです', lesson: 16, label: '〜たほうがいいです' },
  { form: 'ta',   tail: 'り',             lesson: 16, label: '〜たり〜たりします' },
  { form: 'ta',   tail: 'ら',             lesson: 28, label: '〜たら' },
  { form: 'dict', tail: 'ことができますか', lesson: 15, label: '〜ことができます' },
  { form: 'dict', tail: 'ことができます', lesson: 15, label: '〜ことができます' },
  { form: 'dict', tail: 'ことです',       lesson: 15, label: '〜ことです' },
  { form: 'dict', tail: '前に',           lesson: 15, label: '〜前に' },
  { form: 'naide', tail: 'ください',      lesson: 14, label: '〜ないでください' },
  // 〜ても 必須排在 〜てもいいです 旁邊：兩者前半一模一樣，靠 tail 長度分。
  // patternQuestions 取「挖掉的字串最長」的那個，所以 もいいです 會贏過 も，
  // 「食べてもいいですか」不會被誤判成讓步的 〜ても。
  { form: 'te',   tail: 'も',             lesson: 13, label: '〜ても（就算…也）' },
  // 副詞呼應：あまり・全然 後面一定是否定，這是前面的詞決定後面的形。
  { form: 'masuNeg', tail: '', lead: 'あまり', lesson: 24, label: 'あまり〜ません' },
  { form: 'masuNeg', tail: '', lead: '全然',   lesson: 24, label: '全然〜ません' },
];

/**
 * 從已通過的課的例句裡，找出含有句型的句子，把動詞挖掉。
 * 句子是現成的、已經審過讀音的，不自己造句——造出來的句子要重新audit。
 *
 * @param {object[]} lessons 已通過的課
 * @param {object[]} pool 可用的動詞（含組別）
 * @param {number} want 最多幾題
 */
function patternQuestions(lessons, pool, want) {
  const maxLesson = Math.max(...lessons.map((l) => l.id), 1);
  const usable = PATTERNS.filter((p) => p.lesson <= maxLesson);
  // noForce 的動詞讀音是刻意不覆寫的，挖空後標假名會標錯
  const verbs = pool.filter((v) => v.group && !v.noForce);
  if (!usable.length || verbs.length < 2) return [];

  const examples = shuffle(
    lessons.flatMap((l) => l.grammar.flatMap((g) => g.examples)).filter((ex) => !ex.noQuiz)
  );

  const out = [];
  const seen = new Set();
  for (const ex of examples) {
    if (out.length >= want) break;

    // 一句話可能同時命中兩個句型（〜てもいいです 也含 〜てもいいですか 的前綴），
    // 取「挖掉的字串最長」的那個，才不會把 ですか 的 か 留在空格外面。
    let best = null;
    for (const p of usable) {
      for (const v of verbs) {
        const f = p.form === 'stem' ? masuStem(v) : conjugate(v)[p.form]?.kanji;
        if (!f) continue;
        const at = ex.jp.indexOf(f + p.tail);
        if (at < 0) continue;
        // 有些句型的觸發詞在空格「前面」（あまり〜ません），不是後面。
        // 這種題挖掉動詞之後，線索是前半句還留著的那個副詞。
        if (p.lead && !ex.jp.slice(0, at).includes(p.lead)) continue;
        if (!best || f.length + p.tail.length > best.span) {
          best = { p, v, f, at, span: f.length + p.tail.length };
        }
      }
    }
    if (!best) continue;

    const key = `${best.p.label}|${best.v.kanji || best.v.kana}`;
    if (seen.has(key)) continue;          // 同一個句型配同一個動詞不出兩次
    seen.add(key);

    const wrongs = sample(otherForms(best.v, best.p.form), 3);
    if (wrongs.length < 3) continue;
    const choices = shuffle([best.f, ...wrongs]);

    out.push({
      type: 'pattern',
      skillId: `pattern:${best.p.label}`,
      lesson: best.p.lesson,
      title: '這個句型要配哪個形？',
      jp: ex.jp.slice(0, best.at) + '（　）' + ex.jp.slice(best.at + best.f.length),
      zh: ex.zh,
      choices,
      answer: choices.indexOf(best.f),
      choiceKind: 'kanji',
      vocabId: null,
    });
  }
  return out;
}

// ── 答錯之後去哪一課複習 ──────────────────────────────
// 「你助詞常錯」沒有用，「去看第 25 課」才有用。
// skillId 本來就帶著足夠的資訊，這裡只是把它翻成課號。
const FORM_LESSON = { te: 12, nai: 14, dict: 15, ta: 16, nakatta: 21, pot: 26, vol: 27, tara: 28,
                      ba: 34, pass: 35, caus: 36, causPass: 36 };
const PATTERN_LESSON = Object.fromEntries(PATTERNS.map((p) => [p.label, p.lesson]));

/** @returns {number|null} 課號；對不出來就回 null，不要瞎猜一課叫人去看 */
export function lessonForSkill(skillId) {
  if (!skillId) return null;
  const i = skillId.indexOf(':');
  const kind = i < 0 ? skillId : skillId.slice(0, i);
  const rest = i < 0 ? '' : skillId.slice(i + 1);
  if (kind === 'group') return 11;
  if (kind === 'particle') return 25;                       // 助詞總整理
  if (kind === 'form') return FORM_LESSON[rest.split(':')[0]] ?? null;
  if (kind === 'order') return Number(rest.replace(/^L/, '')) || null;
  if (kind === 'pattern') return PATTERN_LESSON[rest] ?? null;
  if (kind === 'adjconnect') return 9;                       // 形容詞連接在第 9 課
  if (kind === 'gurai') return 17;                           // ぐらい／ごろ 在第 17 課
  return null;
}

// ── 形容詞連接（〜くて／〜で）────────────────────────
//
// 官方もんだい1 會挖掉連接形：「（　）おいしい店」→ 安い／安くて／安かった／安。
// 四個都是真的形，刪不掉，只能靠「後面還有一個形容詞，所以要用連接形」來判斷。
//
// 以前出不了這種題，因為單字上沒有「這是い形容詞還是な形容詞」的標記，
// 而選 くて 還是 で 完全取決於那個標記。現在單字有 adj 欄位了。
function adjConnectQuestions(lessons, pool, want) {
  const adjs = pool.filter((a) => a.adj === 'i' || a.adj === 'na');
  if (adjs.length < 2) return [];

  const examples = shuffle(
    lessons.flatMap((l) => l.grammar.flatMap((g) => g.examples)).filter((ex) => !ex.noQuiz)
  );

  const out = [];
  const seen = new Set();
  for (const ex of examples) {
    if (out.length >= want) break;
    for (const a of adjs) {
      const forms = conjugateAdj(a);
      const at = ex.jp.indexOf(forms.te);
      if (at < 0) continue;
      const after = ex.jp.slice(at + forms.te.length);
      // 後面要還有東西，不然挖掉之後看不出它在連接什麼
      if (after.length < 2) continue;
      // な形容詞的連接形是「静かで」，但「静かです・静かでした・静かでしょう」
      // 同樣以「静かで」開頭。不擋掉的話會把です拆成「で＋す」，
      // 挖出「（　）す。」這種不是題目的東西，而且標的正解是錯的。
      if (a.adj === 'na' && /^(す|し)/.test(after)) continue;

      const key = a.kanji || a.kana;
      if (seen.has(key)) continue;        // 同一個形容詞只出一次

      const others = [forms.plain, forms.past, forms.neg, forms.adv, forms.attr]
        .filter((x) => x && x !== forms.te);
      const wrongs = sample([...new Set(others)], 3);
      if (wrongs.length < 3) continue;
      seen.add(key);
      const choices = shuffle([forms.te, ...wrongs]);

      out.push({
        type: 'adj-connect',
        skillId: `adjconnect:${a.adj}`,
        lesson: 9,
        title: '這裡要用哪個形？',
        jp: ex.jp.slice(0, at) + '（\u3000）' + after,
        zh: ex.zh,
        choices,
        answer: choices.indexOf(forms.te),
        choiceKind: 'kanji',
        vocabId: null,
      });
      break;
    }
  }
  return out;
}

// ── 量詞後面的「ぐらい」──────────────────────────────
//
// 只出「數量＋ぐらい」這個方向，不出「時刻＋ごろ」。
// 理由：×三つごろ 絕對錯，但「七時ぐらい」在現代日語裡是通的——
// 課本教「時刻用ごろ」，可是拿它當選擇題會把學習者對的答案判成錯。
// 寧可少出一種題，不要教錯。
const QUANTITY_END = /[一二三四五六七八九十百千つ本枚回人冊台個分円]$/;

function guraiQuestions(lessons, want) {
  const examples = shuffle(
    lessons.flatMap((l) => l.grammar.flatMap((g) => g.examples)).filter((ex) => !ex.noQuiz)
  );
  const out = [];
  for (const ex of examples) {
    if (out.length >= want) break;
    const at = ex.jp.indexOf('ぐらい');
    if (at <= 0) continue;
    if (!QUANTITY_END.test(ex.jp.slice(0, at))) continue;   // 前面不是量，跳過
    const choices = shuffle(['ぐらい', 'ごろ', 'まで', 'など']);
    out.push({
      type: 'gurai',
      skillId: 'gurai',
      lesson: 17,
      title: '填入正確的詞',
      jp: ex.jp.slice(0, at) + '（　）' + ex.jp.slice(at + 3),
      zh: ex.zh,
      choices,
      answer: choices.indexOf('ぐらい'),
      choiceKind: 'text',
      vocabId: null,
    });
  }
  return out;
}

// 搭配題（文脈規定）。四個選項都是真的動詞、都是同一個形，差別只在「配不配這個
// 名詞」——考卷常考，而課程只給了單字的中文解釋，從來沒說過哪個動詞吃哪個受詞。
// あけます 和 つけます 中文都是「開」，靠中文永遠分不出來，只能靠搭配。
// 句子手寫，不從例句生：要有上下文（開還是關）才分得出 つけて／けして。
const COLLOCATIONS = [
  { jp: 'ニュースが見たいですから、テレビを（　）ください。', zh: '我想看新聞，請把電視打開。',
    a: 'つけて', d: ['けして', 'あけて', 'しめて'], lesson: 12 },
  { jp: '部屋が暗いですね。電気を（　）ください。', zh: '房間好暗，請開燈。',
    a: 'つけて', d: ['けして', 'あけて', 'しめて'], lesson: 12 },
  { jp: 'もう寝ますから、電気を（　）ください。', zh: '要睡了，請把燈關掉。',
    a: 'けして', d: ['つけて', 'あけて', 'しめて'], lesson: 12 },
  { jp: '暑いですから、窓を（　）ください。', zh: '很熱，請把窗戶打開。',
    a: 'あけて', d: ['しめて', 'つけて', 'けして'], lesson: 11 },
  { jp: '寒いですから、ドアを（　）ください。', zh: '很冷，請把門關上。',
    a: 'しめて', d: ['あけて', 'つけて', 'けして'], lesson: 11 },
  { jp: '寒いですから、コートを（　）ください。', zh: '很冷，請穿上大衣。',
    a: 'きて', d: ['はいて', 'かぶって', 'かけて'], lesson: 23 },
  { jp: '靴を（　）、外に出ます。', zh: '穿上鞋，出門去。',
    a: 'はいて', d: ['きて', 'かぶって', 'かけて'], lesson: 23 },
  { jp: '暑いですから、帽子を（　）ください。', zh: '很熱，請戴上帽子。',
    a: 'かぶって', d: ['きて', 'はいて', 'かけて'], lesson: 23 },
  { jp: '眼鏡を（　）、本を読みます。', zh: '戴上眼鏡看書。',
    a: 'かけて', d: ['きて', 'はいて', 'かぶって'], lesson: 23 },
  { jp: '友達に電話を（　）ました。', zh: '打了電話給朋友。',
    a: 'かけ', d: ['し', 'とり', 'つけ'], lesson: 23 },
  { jp: '駅でバスに（　）ました。', zh: '在車站搭上了公車。',
    a: 'のり', d: ['おり', 'はいり', 'あるき'], lesson: 16 },
  { jp: '次の駅で電車を（　）ます。', zh: '下一站下電車。',
    a: 'おり', d: ['のり', 'はいり', 'あるき'], lesson: 16 },
  { jp: '朝、シャワーを（　）ます。', zh: '早上沖澡。',
    a: 'あび', d: ['はいり', 'あらい', 'のみ'], lesson: 16 },
  { jp: 'お風呂に（　）ます。', zh: '泡澡。',
    a: 'はいり', d: ['あび', 'あらい', 'のり'], lesson: 16 },
  { jp: 'ここで写真を（　）ください。', zh: '請在這裡拍張照。',
    a: 'とって', d: ['して', 'かいて', 'つくって'], lesson: 13 },
  { jp: '薬を（　）ました。', zh: '吃了藥。',
    a: 'のみ', d: ['たべ', 'し', 'つかい'], lesson: 3 },
];

/**
 * 搭配題：哪個動詞配這個名詞。
 * @param {object[]} lessons 已通過的課——沒上到的課的搭配不該出現
 */
function collocationQuestions(lessons, want) {
  const done = new Set(lessons.map((l) => l.id));
  const out = [];
  for (const c of shuffle(COLLOCATIONS.filter((c) => done.has(c.lesson)))) {
    if (out.length >= want) break;
    const choices = shuffle([c.a, ...c.d]);
    out.push({
      type: 'collocation',
      skillId: 'collocation',
      lesson: c.lesson,
      title: '填入正確的動詞',
      jp: c.jp,
      zh: c.zh,
      choices,
      answer: choices.indexOf(c.a),
      choiceKind: 'text',
      vocabId: null,
    });
  }
  return out;
}

// 自動詞・他動詞。考卷最愛考的一題：給你助詞，叫你選動詞。
// ドアが（　）→ 只能選自動詞；ドアを（　）→ 只能選他動詞。
// 干擾項全部取「另一邊」的動詞——所以刪去法在這裡剛好就是要教的規則本身。
const TR_PAIRS = [
  { n: 'ドア',     i: '閉まりました',   t: '閉めました',     zi: '門關上了。',       zt: '我把門關上了。' },
  { n: '窓',       i: '汚れました',     t: '汚しました',     zi: '窗戶髒了。',       zt: '我把窗戶弄髒了。' },
  { n: '電気',     i: '消えました',     t: '消しました',     zi: '燈滅了。',         zt: '我把燈關了。' },
  { n: '車',       i: '止まりました',   t: '止めました',     zi: '車停下來了。',     zt: '我把車停下來了。' },
  { n: '人',       i: '集まりました',   t: '集めました',     zi: '人聚集起來了。',   zt: '我把人召集起來了。' },
  { n: '財布',     i: '見つかりました', t: '見つけました',   zi: '錢包找到了。',     zt: '我找到了錢包。' },
  { n: '荷物',     i: '落ちました',     t: '落としました',   zi: '行李掉了。',       zt: '我把行李弄掉了。' },
  { n: 'パソコン', i: '壊れました',     t: '壊しました',     zi: '電腦壞了。',       zt: '我把電腦弄壞了。' },
  { n: 'お金',     i: '残りました',     t: '残しました',     zi: '錢剩下來了。',     zt: '我把錢留下來了。' },
];

/**
 * 自他動詞題：助詞決定要選哪一邊。
 * が→自動詞、を→他動詞。干擾項一律取相反那一類，三個都真的是詞、
 * 三個都真的不能用——答對只能靠規則，猜不到。
 */
function transitivityQuestions(lessons, want) {
  if (!lessons.some((l) => l.id >= 33)) return [];      // 還沒上到第 33 課
  const out = [];
  for (const p of shuffle(TR_PAIRS)) {
    if (out.length >= want) break;
    const intr = Math.random() < 0.5;                   // 這題考 が 還是 を
    const others = shuffle(TR_PAIRS.filter((x) => x.n !== p.n)).slice(0, 2);
    const correct = intr ? p.i : p.t;
    const wrong = [intr ? p.t : p.i, ...others.map((x) => (intr ? x.t : x.i))];
    const choices = shuffle([correct, ...wrong]);
    out.push({
      type: 'transitivity',
      skillId: 'transitivity',
      lesson: 33,
      title: intr ? '助詞是 が——該用自動詞還是他動詞' : '助詞是 を——該用自動詞還是他動詞',
      jp: p.n + (intr ? 'が' : 'を') + '（　）。',
      zh: intr ? p.zi : p.zt,
      choices,
      answer: choices.indexOf(correct),
      choiceKind: 'text',
      vocabId: null,
    });
  }
  return out;
}
