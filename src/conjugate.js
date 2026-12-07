// 動詞活用。給 ます形（漢字寫法與假名）和組別，算出所有 N5 會用到的形態。
//
// 課程資料只需要寫 ます形 和 group，其餘全部由這裡推導，好處有兩個：
//   1. 活用題的正確答案與「套錯規則」的干擾項都能自動生成
//   2. 所有變化形登記給斷詞器後，食べて／書かない 會被當成一塊，不會被切碎
//
// group: 1 = I 類（五段）、2 = II 類（一段）、3 = III 類（します／来ます）

// I 類：ます前一個字（い段）→ 各形態
const TE   = { き:'いて', ぎ:'いで', し:'して', ち:'って', り:'って', い:'って', に:'んで', び:'んで', み:'んで' };
const NAI  = { き:'か',   ぎ:'が',   し:'さ',   ち:'た',   り:'ら',   い:'わ',   に:'な',   び:'ば',   み:'ま'   };
const DICT = { き:'く',   ぎ:'ぐ',   し:'す',   ち:'つ',   り:'る',   い:'う',   に:'ぬ',   び:'ぶ',   み:'む'   };
// 可能形：い段→え段。意向形：い段→お段＋う。
const POT  = { き:'け',   ぎ:'げ',   し:'せ',   ち:'て',   り:'れ',   い:'え',   に:'ね',   び:'べ',   み:'め'   };
const VOL  = { き:'こ',   ぎ:'ご',   し:'そ',   ち:'と',   り:'ろ',   い:'お',   に:'の',   び:'ぼ',   み:'も'   };

const teToTa = (te) => te.replace(/て$/, 'た').replace(/で$/, 'だ');

/**
 * 對一個字串（漢字寫法或假名皆可，兩者結尾的送り仮名相同）做基本四形。
 * @param {string} base  ます形
 * @param {string} kana  ます形的假名（用來判斷特例）
 * @param {boolean} isKana base 本身是不是假名
 */
function baseForms(base, kana, group, isKana) {
  const stem = base.slice(0, -2);              // 去掉 ます

  if (group === 3) {
    if (kana.endsWith('します')) {
      const s = base.slice(0, -3);
      // 可能形不規則：します → できます（不是 ×しられます）
      return { te: s + 'して', ta: s + 'した', nai: s + 'しない', dict: s + 'する',
               pot: s + 'できます', vol: s + 'しよう', ba: s + 'すれば',
               pass: s + 'されます',                 // します→されます（×しられます）
               caus: s + 'させます',                 // 使役：します→させます
               causPass: s + 'させられます' };
    }
    if (kana === 'きます') {                      // 来ます：假名不規則，漢字不變
      return isKana
        ? { te: 'きて', ta: 'きた', nai: 'こない', dict: 'くる', pot: 'こられます',
            vol: 'こよう', ba: 'くれば', pass: 'こられます',
            caus: 'こさせます', causPass: 'こさせられます' }
        : { te: stem + 'て', ta: stem + 'た', nai: stem + 'ない', dict: stem + 'る',
            pot: stem + 'られます', vol: stem + 'よう', ba: stem + 'れば',
            pass: stem + 'られます',
            caus: stem + 'させます', causPass: stem + 'させられます' };
    }
  }

  if (group === 2) {
    // II 類的受身形和可能形長得一模一樣：食べられます 兩個意思都有
    return { te: stem + 'て', ta: stem + 'た', nai: stem + 'ない', dict: stem + 'る',
             pot: stem + 'られます', vol: stem + 'よう', ba: stem + 'れば',
             pass: stem + 'られます',
             caus: stem + 'させます', causPass: stem + 'させられます' };
  }

  // I 類
  const last = stem.slice(-1);
  const s = stem.slice(0, -1);
  if (!TE[last]) throw new Error(`無法活用：${base}（${kana}）`);

  let te = s + TE[last];
  if (kana === 'いきます') te = s + 'って';       // 行きます → 行って，唯一的例外
  let nai = s + NAI[last] + 'ない';
  if (kana === 'あります') nai = 'ない';           // あります 的否定是 ない，不是 あらない
  return { te, ta: teToTa(te), nai, dict: s + DICT[last],
           pot: s + POT[last] + 'ます', vol: s + VOL[last] + 'う',
           ba: s + POT[last] + 'ば',                   // 条件形：い段→え段＋ば
           pass: s + NAI[last] + 'れます',             // 受身形：い段→あ段＋れます
           caus: s + NAI[last] + 'せます',             // 使役形：い段→あ段＋せます
           // 使役受身的 I 類口語縮約：×書かせられます → 書かされます
           // （し 結尾的動詞不能縮：話させられます 不會變成 ×話さされます）
           causPass: s + NAI[last] + (last === 'し' ? 'せられます' : 'されます') };
}

/**
 * @param {{kanji: string|null, kana: string, group: number}} v
 * @returns {Record<string, {kanji: string, kana: string}>}
 *   masu / te / ta / nai / dict / naide / nakereba / nakute / nakatta / tari / tara /
 *   pot / vol / masuNeg / masuPast / masuPastNeg
 */
export function conjugate(v) {
  const kanjiBase = v.kanji || v.kana;
  const k = baseForms(kanjiBase, v.kana, v.group, !v.kanji);
  const h = baseForms(v.kana, v.kana, v.group, true);

  const pair = (a, b) => ({ kanji: a, kana: b });
  const naiStem = (x) => x.slice(0, -2);          // 去掉 ない

  return {
    masu:     pair(kanjiBase, v.kana),
    te:       pair(k.te, h.te),
    ta:       pair(k.ta, h.ta),
    nai:      pair(k.nai, h.nai),
    dict:     pair(k.dict, h.dict),
    naide:    pair(k.nai + 'で', h.nai + 'で'),
    nakereba: pair(naiStem(k.nai) + 'なければ', naiStem(h.nai) + 'なければ'),
    nakute:   pair(naiStem(k.nai) + 'なくて',   naiStem(h.nai) + 'なくて'),
    nakatta:  pair(naiStem(k.nai) + 'なかった', naiStem(h.nai) + 'なかった'),
    tari:     pair(k.ta + 'り', h.ta + 'り'),
    tara:     pair(k.ta + 'ら', h.ta + 'ら'),       // 条件形：た形＋ら
    // 丁寧形的過去與否定。考卷上大量出現（あまり降りませんでした），
    // 以前這裡只有普通形，所以這些形既不能當正解也不能當干擾項。
    masuNeg:     pair(kanjiBase.slice(0, -2) + 'ません',       v.kana.slice(0, -2) + 'ません'),
    masuPast:    pair(kanjiBase.slice(0, -2) + 'ました',       v.kana.slice(0, -2) + 'ました'),
    masuPastNeg: pair(kanjiBase.slice(0, -2) + 'ませんでした', v.kana.slice(0, -2) + 'ませんでした'),
    pot:      pair(k.pot, h.pot),                   // 可能形
    vol:      pair(k.vol, h.vol),                   // 意向形
    ba:       pair(k.ba, h.ba),                     // 条件形（〜ば）
    pass:     pair(k.pass, h.pass),                 // 受身形（被動）
    caus:     pair(k.caus, h.caus),                 // 使役形（叫某人做）
    causPass: pair(k.causPass, h.causPass),         // 使役受身（被迫做）
  };
}

/**
 * 「套錯規則」的干擾項：學習者真的會犯的錯。
 * 例如 書きます 的て形，錯法有 書きて（當成 II 類）、書って（把 き 當 ち）、書んで（當 み）。
 * @returns {string[]} 不含正解、已去重的錯誤形態（漢字寫法）
 */
export function wrongForms(v, form) {
  const base = v.kanji || v.kana;
  const stem = base.slice(0, -2);
  const s = stem.slice(0, -1);
  const last = stem.slice(-1);
  const c = conjugate(v);
  const correct = c[form].kanji;
  const dict = c.dict.kanji;        // 「辞書形＋よう／れます」是很常見的錯法

  // 依「像不像人會犯的錯」排序，練習題取前三個。
  //   I 類：當成 II 類（書きて）、套錯 I 類規則（書って、書んで）
  //   II 類：多加一個ら（食べらない）、當成 I 類（食べって）
  //   III 類：當成 II 類（しる）、當成 I 類（しって、しらない）
  //
  // 每個干擾項都必須以「不會變的那一段」開頭，否則 します・来ます・見ます 這種
  // 詞幹只有一個字的動詞會產生「らなかった」這種沒有頭的碎片。
  const isII = v.group === 2;
  const isIII = v.group === 3;
  const prefix = v.group === 1 ? s : stem;   // I 類的詞幹末字會變，II／III 類不會

  let cands = [];
  switch (form) {
    case 'te':
      cands = isIII ? [stem + 'って', stem + 'いて', stem + 'んで', stem + 'りて']
            : isII  ? [stem + 'って', stem + 'んで', stem + 'いて', stem + 'りて']
                    : [stem + 'て', s + 'って', s + 'んで', s + 'いて', s + 'して'];
      break;
    case 'ta':
      cands = isIII ? [stem + 'った', stem + 'いた', stem + 'んだ', stem + 'りた']
            : isII  ? [stem + 'った', stem + 'んだ', stem + 'いた', stem + 'りた']
                    : [stem + 'た', s + 'った', s + 'んだ', s + 'いた', s + 'した'];
      break;
    case 'nai':
      cands = isIII ? [stem + 'らない', stem + 'りない', stem + 'かない', stem + 'わない']
            : isII  ? [stem + 'らない', stem + 'わない', stem + 'りない', stem + 'かない']
                    : [stem + 'ない', s + 'かない', s + 'らない', s + 'わない', s + 'まない'];
      break;
    case 'dict':
      cands = isIII ? [stem + 'る', stem + 'く', stem + 'う', stem + 'つ']
            : isII  ? [stem + 'う', stem + 'く', stem + 'つ', stem + 'む']
                    : [stem + 'る', s + 'う', s + 'く', s + 'す', s + 'つ', s + 'む'];
      break;
    case 'tara':
      cands = isIII ? [stem + 'ったら', stem + 'いたら', stem + 'んだら']
            : isII  ? [stem + 'ったら', stem + 'んだら', stem + 'いたら']
                    : [stem + 'たら', s + 'ったら', s + 'んだら', s + 'いたら', s + 'したら'];
      break;
    case 'pot':
      // 典型錯法：I 類誤用被動形（×撮られます）或套成 II 類（×撮りられます）；
      //           II 類漏掉ら（ら抜き，×食べれます）；III 類把 します 當規則動詞（×しられます）
      cands = isIII ? [stem + 'られます', stem + 'れます', stem + 'できます', stem + 'えます']
            : isII  ? [stem + 'れます', stem + 'えます', stem + 'せます', dict + 'れます']
                    : [s + 'られます', stem + 'られます', stem + 'れます', stem + 'えます'];
      break;
    case 'vol':
      // 共通錯法：直接在辞書形後面加よう（×書くよう）
      cands = isIII ? [dict + 'よう', stem + 'ろう', stem + 'おう', stem + 'いよう']
            : isII  ? [dict + 'よう', stem + 'おう', stem + 'ろう', stem + 'とう']
                    : [stem + 'よう', dict + 'よう', s + 'おう', s + 'とう', s + 'もう'];
      break;
    case 'ba':
      // 典型錯法：I 類套成 II 類（×書きれば）、辞書形直接加ば（×書くば）、
      //           II 類漏掉れ（×食べば）、III 類把 します 當規則動詞（×しれば）
      cands = isIII ? [stem + 'れば', dict + 'ば', stem + 'ば', stem + 'られば']
            : isII  ? [stem + 'ば', dict + 'ば', stem + 'られば', stem + 'えば']
                    : [stem + 'れば', dict + 'ば', s + (NAI[last] || '') + 'ば'];
      break;
    case 'pass':
      // 典型錯法：I 類當成 II 類（×書きられます）或跟可能形搞混（×書けます）；
      //           II 類漏掉ら（×食べれます）；III 類把 します 當規則動詞（×しられます）
      cands = isIII ? [stem + 'られます', stem + 'れます', stem + 'あれます']
            : isII  ? [stem + 'れます', stem + 'あれます', dict + 'られます']
                    : [stem + 'られます', s + POT[last] + 'ます', stem + 'れます'];
      break;
    case 'caus':
      // 典型錯法：I 類跟受身混（×書かれます）、當成 II 類（×書きさせます）；
      //           II 類漏掉さ（×食べせます）；III 類 ×しさせます
      cands = isIII ? [stem + 'させます', stem + 'せます', stem + 'られます']
            : isII  ? [stem + 'せます', stem + 'あせます', dict + 'させます']
                    : [stem + 'させます', s + NAI[last] + 'れます', stem + 'せます'];
      break;
    case 'causPass':
      // 典型錯法：只變使役沒變受身、只變受身沒變使役、I 類該縮沒縮
      cands = isIII ? [stem + 'させます', stem + 'されます', stem + 'させれます']
            : isII  ? [stem + 'させます', stem + 'られます', stem + 'させれます']
                    // ⚠️ 不能拿 書かせられます 當干擾項——那是沒縮約的正式形，
                    //    和 書かされます 一樣對，出了會把對的判成錯
                    : [s + NAI[last] + 'せます', s + NAI[last] + 'れます',
                       stem + 'させられます'];
      break;
    case 'nakatta':
      cands = isIII ? [stem + 'らなかった', stem + 'りなかった', stem + 'かなかった', stem + 'わなかった']
            : isII  ? [stem + 'らなかった', stem + 'わなかった', stem + 'りなかった', stem + 'かなかった']
                    : [stem + 'なかった', s + 'かなかった', s + 'らなかった', s + 'わなかった', s + 'まなかった'];
      break;
  }
  return [...new Set(cands)].filter(
    (x) => x && x !== correct && x !== base && x.startsWith(prefix) && x.length > prefix.length
  );
}

export const GROUP_LABEL = { 1: 'I 類', 2: 'II 類', 3: 'III 類' };
export const FORM_LABEL = {
  te: 'て形', ta: 'た形', nai: 'ない形', dict: '辞書形', nakatta: '過去否定的普通形',
  tara: '〜たら（条件形）', pot: '可能形', vol: '意向形', ba: '〜ば（条件形）',
  pass: '受身形（被動）', caus: '使役形（叫人做）', causPass: '使役受身形（被迫做）',
};

/**
 * 同一個動詞「真的存在」的其他形，用來當選擇題的干擾項。
 *
 * wrongForms 生的是套錯規則的形（×食べりて、×書んで）——那些字串不存在。
 * 在選擇題裡，不存在的選項等於免費的刪去法：學習者不必知道規則，
 * 光看「這不像字」就能砍掉三個，然後以為自己會了。
 *
 * 真題的四個選項全是實際存在的形（食べる／食べ／食べた／食べて），
 * 一個都刪不掉，只能靠「這個句型要配哪個形」來判斷。這裡照那個做。
 *
 * @param {object} v ます形與組別
 * @param {string} form 正解的形（不會被選進來）
 * @returns {string[]} 其他形的漢字寫法，已去重
 */
export function otherForms(v, form) {
  const c = conjugate(v);
  const pool = ['masu', 'stem', 'dict', 'te', 'ta', 'nai', 'tara', 'nakatta',
                'masuNeg', 'masuPast', 'masuPastNeg'];
  const correct = form === 'stem' ? masuStem(v) : c[form]?.kanji;
  return [...new Set(
    pool
      .filter((f) => f !== form)
      .map((f) => (f === 'stem' ? masuStem(v) : c[f].kanji))
      .filter((x) => x && x !== correct)
  )];
}

/** ます形去掉「ます」：食べます → 食べ。真題很愛拿它當干擾項。 */
export function masuStem(v) {
  return (v.kanji || v.kana).slice(0, -2);
}

// ── 形容詞的變化 ──────────────────────────────────────
// 動詞有 group，形容詞以前什麼標記都沒有，所以「安い → 安くて」這種題出不了。
// 現在單字上有 adj: 'i' | 'na'。
//
// 真題考的是「（　）おいしい店」這種連接形，誘答是同一個形容詞的其他真實形
// （安い／安かった／安く／安くて），全部存在，刪不掉。
/**
 * @param {{kanji: string|null, kana: string, adj: 'i'|'na'}} a
 * @returns {Record<string, string>} 各形的漢字寫法
 */
export function conjugateAdj(a) {
  const base = a.kanji || a.kana;
  if (a.adj === 'na') {
    return {
      plain: base, attr: base + 'な', te: base + 'で',
      past: base + 'でした', neg: base + 'じゃない', adv: base + 'に',
    };
  }
  // いい／良い 整個不規則：よくて・よかった・よくない，沒有 ×いくて
  const irregular = a.kana === 'いい' || a.kana === 'よい';
  const stem = irregular ? (a.kanji ? a.kanji.slice(0, -1) : 'よ') : base.slice(0, -1);
  return {
    plain: base, attr: base, te: stem + 'くて',
    past: stem + 'かった', neg: stem + 'くない',
    pastNeg: stem + 'くなかった', adv: stem + 'く',
  };
}
