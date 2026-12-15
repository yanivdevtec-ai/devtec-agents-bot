/* Devtec app – order text → exact SAP SKUs (15.12.2026)
 * Turns what an agent types or SAYS ("סודפלקס PU42 לבן 360 יחידות 17 שקל, וטי רקס שקוף 100 יח׳ 30 ש״ח")
 * into order lines with the REAL SKU from the SKU list (table דבטק_מקטים, same list as the returns form).
 * It never guesses silently: a line is "ok" only when exactly one SKU fits product + colour + packaging.
 * Otherwise the line stops for the agent: choose (several fit), nocolor (no such colour), none (product not found),
 * and quantity / price that were not said clearly are flagged. The agent must tick every line before the form is made.
 * Pure functions – runs in the app and in tests (node). window.DvOrder / module.exports.
 */
(function (root) {
  var FIN = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  function nz(s) { return String(s || '').toLowerCase().replace(/[֑-ׇ]/g, '').replace(/[ךםןףץ]/g, function (c) { return FIN[c]; }).replace(/["'״׳`\-–_.,\/()+:;!?]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function ph(s) { return nz(s).replace(/[אהויע\s]/g, '').replace(/(.)\1+/g, '$1'); }

  // ---------- spoken forms → written forms ----------
  // letters as people say them ("פי יו 42" = PU42, "אם אס" = MS) and common spoken product names
  var SPOKEN = [
    [/פי\s*יו/g, 'pu'], [/אמ\s*אס|אם\s*אס|אמאס/g, 'ms'], [/טי\s*אר(?![א-ת])/g, 'tr'], [/די\s*פי/g, 'dp'], [/אס\s*טי(?![א-ת])/g, 'st'],
    [/אפ\s*סי|אף\s*סי/g, 'fc'], [/אפ\s*איקס|אף\s*איקס/g, 'fx'], [/סי\s*די(?![א-ת])/g, 'cd'], [/אי\s*פי\s*די\s*אמ|אי\s*פי\s*די\s*אם/g, 'epdm'],
    [/פי\s*וי\s*סי/g, 'pvc'], [/וואן\s*סי/g, '1c'], [/טי\s*רקס|טירקס|טי-רקס|תי\s*רקס/g, 'טי רקס'],
    [/סודה\s*פלקס|סודאפלקס|סודפלקס|סודהפלקס|סודה-פלקס/g, 'סודפלקס'], 
    [/ג['׳]?ל\s/g, 'ג׳ל ']
  ];
  var UNITS = { 'אחד': 1, 'אחת': 1, 'שניים': 2, 'שתיים': 2, 'שנים': 2, 'שתים': 2, 'שני': 2, 'שתי': 2, 'שלוש': 3, 'שלושה': 3, 'שלושת': 3, 'ארבע': 4, 'ארבעה': 4, 'ארבעת': 4, 'חמש': 5, 'חמישה': 5, 'חמשת': 5, 'שש': 6, 'שישה': 6, 'ששת': 6, 'שבע': 7, 'שבעה': 7, 'שבעת': 7, 'שמונה': 8, 'שמונת': 8, 'תשע': 9, 'תשעה': 9, 'תשעת': 9, 'עשר': 10, 'עשרה': 10, 'עשרת': 10 };
  var TENS = { 'עשרים': 20, 'שלושים': 30, 'ארבעים': 40, 'חמישים': 50, 'שישים': 60, 'שבעים': 70, 'שמונים': 80, 'תשעים': 90 };
  // Hebrew number words → digits ("שלוש מאות שישים" → 360, "אלף ומאתיים" → 1200, "17 וחצי" → 17.5)
  function wordsToDigits(text) {
    var toks = String(text).split(/(\s+)/), outp = [], cur = null, part = 0, lastK = '';
    function val(w) {
      w = w.replace(/^ו/, '');
      if (UNITS[w] !== undefined) return { v: UNITS[w], k: 'u' };
      if (TENS[w] !== undefined) return { v: TENS[w], k: 't' };
      if (w === 'מאה') return { v: 100, k: 'h' }; if (w === 'מאתיים') return { v: 200, k: 'h' }; if (w === 'מאות') return { v: 100, k: 'hm' };
      if (w === 'אלף') return { v: 1000, k: 'th' }; if (w === 'אלפיים') return { v: 2000, k: 'th' }; if (w === 'אלפים') return { v: 1000, k: 'thm' };
      return null;
    }
    function flush() { if (cur !== null) { outp.push(String(cur + part)); cur = null; part = 0; lastK = ''; } }
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i]; if (/^\s+$/.test(t)) { if (cur === null) outp.push(t); continue; }
      var x = val(t);
      // "עשר"/"עשרה" after a unit word = teens (אחד עשר = 11)
      if (x && cur !== null && (t === 'עשר' || t === 'עשרה') && part > 0 && part < 10) { part += 10; continue; }
      if (!x) { if (cur !== null) { flush(); outp.push(' '); } outp.push(t); continue; }
      if (cur !== null && ((x.k === 'h' && part > 0) || (x.k === 't' && lastK && (lastK === 't' || lastK === 'u')) || (x.k === 'u' && lastK === 'u'))) { flush(); outp.push(' '); }
      if (cur === null) { cur = 0; part = 0; }
      lastK = x.k;
      if (x.k === 'hm') { part = (part || 1) * 100; continue; }
      if (x.k === 'thm' || x.k === 'th') { var mult = x.k === 'thm' ? (part || 1) : (part ? part : 1) * (x.v / 1000); cur += (x.k === 'thm' ? mult * 1000 : (part ? part * 1000 : x.v)); part = 0; continue; }
      part += x.v;
    }
    flush();
    return outp.join('').replace(/(\d+)\s+וחצי/g, function (m, n) { return String(Number(n) + 0.5); }).replace(/\s+/g, ' ');
  }

  // ---------- colours and packaging ----------
  // colours are matched as WHOLE words (prefix ב/ה/ו allowed – "בלבן", "השחור"; not "לאבן" = for stone, not "חום גבוה" = heat)
  var CW = { 'לבן': 'לבן', 'לבנה': 'לבן', 'לבנים': 'לבן', 'white': 'לבן', 'שחור': 'שחור', 'שחורה': 'שחור', 'black': 'שחור',
    'אפור': 'אפור', 'אפורה': 'אפור', 'grey': 'אפור', 'gray': 'אפור', 'שקוף': 'שקוף', 'שקופה': 'שקוף', 'transparent': 'שקוף', 'clear': 'שקוף', 'crystal': 'שקוף',
    'אבן': 'אבן', 'stone': 'אבן', "בז'": 'אבן', 'בז׳': 'אבן', 'בז': 'אבן', 'בייג': 'אבן', "בייג'": 'אבן', 'חום': 'חום', 'חומה': 'חום', 'brown': 'חום',
    'ירוק': 'ירוק', 'green': 'ירוק', 'אדום': 'אדום', 'red': 'אדום', 'כחול': 'כחול', 'blue': 'כחול', 'צהוב': 'צהוב', 'yellow': 'צהוב',
    'כסוף': 'כסוף', 'silver': 'כסוף', 'אנתרציט': 'אנתרציט', 'אנטרציט': 'אנתרציט', 'anthracite': 'אנתרציט', 'שמנת': 'שמנת', 'קרם': 'שמנת', 'cream': 'שמנת', 'ivory': 'שמנת', 'טרקוטה': 'טרקוטה', 'terracotta': 'טרקוטה' };
  function words(s) { return String(s || '').toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/[,.;:()\/\-–_+!?]/g, ' ').split(/\s+/).filter(Boolean); }
  function cword(w) { if (CW[w]) return CW[w]; var m = w.match(/^[בהו](.{3,})$/); if (m && CW[m[1]]) return CW[m[1]]; return ''; }
  // returns [{c: colour, i: first word index, n: number of words}]
  function colorHits(s) {
    var ws = words(s), out = [];
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i], nx = ws[i + 1] || '';
      if (w === 'ral' && nx === '1013') { out.push({ c: 'אבן', i: i, n: 2 }); i++; continue; }
      if (w === 'silver' && (nx === 'grey' || nx === 'gray')) { out.push({ c: 'אפור', i: i, n: 2 }); i++; continue; }   // "silver grey" = grey
      if (w === 'אפור' && nx === 'סילבר') { out.push({ c: 'אפור', i: i, n: 2 }); i++; continue; }
      if ((w === 'dark' || w === 'light') && (nx === 'grey' || nx === 'gray')) { out.push({ c: w === 'dark' ? 'אפור כהה' : 'אפור בהיר', i: i, n: 2 }); i++; continue; }
      var c = cword(w); if (!c) continue;
      if (c === 'חום' && /^גבוה|^גבוהה|^גבוהות/.test(nx)) continue;
      if (c === 'אפור' && /^כהה$/.test(nx)) { out.push({ c: 'אפור כהה', i: i, n: 2 }); i++; continue; }
      if (c === 'אפור' && /^בהיר/.test(nx)) { out.push({ c: 'אפור בהיר', i: i, n: 2 }); i++; continue; }
      out.push({ c: c, i: i, n: 1 });
    }
    return out;
  }
  function colorsOf(s) { var u = []; colorHits(s).forEach(function (h) { if (u.indexOf(h.c) < 0) u.push(h.c); }); return u; }
  function colorOf(s) { var c = colorsOf(s); return c.length === 1 ? c[0] : ''; }
  function stripColors(s) { var ws = String(s).split(/\s+/), hits = colorHits(s); if (!hits.length) return s;
    // remove by position on the same word split (words() drops punctuation only, so indexes match a plain whitespace split of cleaned text)
    var clean = words(s), drop = {}; hits.forEach(function (h) { for (var k = 0; k < h.n; k++) drop[h.i + k] = 1; });
    return ' ' + clean.filter(function (w, i) { return !drop[i]; }).join(' ') + ' '; }
  var PACKS = [['שרוול', /שרוול|נקניק|sausage|foil/i], ['טיובה', /טיוב|שפופר|שפורפר|קרטוש|מחסנית|תרמיל|cartridge/i], ['פח', /(^|\s)ב?(פח|פחים|פחית|tin)(?=[\s,.]|$)/i], ['דלי', /דלי|bucket/i], ['ספריי', /ספריי|תרסיס|spray|aerosol/i]];
  function packOf(s) { for (var i = 0; i < PACKS.length; i++) if (PACKS[i][1].test(s)) return PACKS[i][0]; return ''; }
  function sizeOf(s) {   // volume / weight in the description: 600 מ"ל, 310ML, 15 ק"ג, 2.5 ליטר
    var m = String(s).match(/(\d+(?:\.\d+)?)\s*(?:ml|מ"ל|מ״ל|מל)(?=[\s,.]|$)/i);
    if (m) return { n: Number(m[1]), u: 'ml' };
    m = String(s).match(/(\d+(?:\.\d+)?)\s*(?:kg|ק"ג|ק״ג|קג|קילו)/i); if (m) return { n: Number(m[1]), u: 'kg' };
    m = String(s).match(/(\d+(?:\.\d+)?)\s*(?:ליטר|ltr|lt|l)\b/i); if (m) return { n: Number(m[1]) * 1000, u: 'ml' };
    m = String(s).match(/(\d+(?:\.\d+)?)\s*(?:mm|ממ|מ"מ|מ״מ|מילימטרים|מילימטר|מילים)(?=[\s,.*]|$)/i); if (m) return { n: Number(m[1]), u: 'mm' };
    return null;
  }

  // ---------- catalog ----------
  function buildIndex(data) {
    var aliases = {};
    (data && data.prods || []).forEach(function (p) { aliases[nz(p.p)] = (p.p || '') + ' ' + (p.a || ''); });
    var specs = {}; (data && data.prods || []).forEach(function (p) { if (p.f) specs[nz(p.p)] = { f: p.f, name: p.p }; });
    var models = [];   // distinctive model words of each catalog product (must contain a digit)
    (data && data.prods || []).forEach(function (p) {
      nz((p.p || '') + ' ' + (p.a || '')).split(' ').forEach(function (w) { if (w.length >= 3 && /\d/.test(w) && /[a-z]/.test(w)) models.push([w, p.p]); });
    });
    var modelCount = {}; models.forEach(function (m) { modelCount[m[0]] = (modelCount[m[0]] || {}); modelCount[m[0]][m[1]] = 1; });
    function guessProd(s) {
      var ws = nz(s.s + ' ' + s.d).split(' '), found = {};
      ws.forEach(function (w) { var c = modelCount[w]; if (c) Object.keys(c).forEach(function (pn) { found[pn] = 1; }); });
      var k = Object.keys(found); return k.length ? k : [];
    }
    return (data && data.skus || []).map(function (s) {
      var al = s.p ? (aliases[nz(s.p)] || s.p) : '';
      if (!s.p || !aliases[nz(s.p)]) { var g = guessProd(s); if (g.length && g.length <= 3) { al += ' ' + g.map(function (pn) { return aliases[nz(pn)] || pn; }).join(' '); if (!s.p) s = Object.assign({}, s, { p: g[0] }); } }
      var fam0 = nz(s.p || s.h || s.d.split(' ').slice(0, 2).join(' '));
      var snd = data && data.sounds && data.sounds[fam0] ? ' ' + data.sounds[fam0].join(' ') : '';   // product-sounds.json
      var txt = s.s + ' ' + s.d + ' ' + (s.h || '') + ' ' + al + snd;
      var n = nz(txt);
      var sp = s.p ? specs[nz(s.p)] : null;
      return { sku: s.s, d: s.d, h: s.h || '', prod: s.p || '', n: n, w: n.split(' '), p: ph(txt), fam: nz(s.p || s.h || s.d.split(' ').slice(0, 2).join(' ')),
        color: colorOf(s.d), mixed: colorsOf(s.d).length > 1, pack: packOf(s.d), size: sizeOf(s.d), spec: sp };
    });
  }

  var STOP = ' ככה כך כמו זה הזה הזאת ואני אנחנו נא תביא תביאי תשלח תשלחי במחיר בעלות מידה המידה מהמידה מעמידה בגודל גודל קטן קטנה הקטנה הקטן קטנים קטנות גדול גדולה הגדולה הגדול אני רוצה רוצים בבקשה תוסיף תוסיפי להוסיף הזמנה להזמנה הזמנת טופס הצעת מחיר של עם גם את לי לו תכין תכיני להכין להוציא תוציא הוצא צבע בצבע כמות מחיר ליחידה ליח ליחי יחידה סהכ סך הכל בערך ועוד וגם עוד לקוח ללקוח צריך צריכים שקל שקלים שח ₪ ש ח יח יחידות קרטון קרטונים ב '.split(' ').reduce(function (o, w) { if (w) o[w] = 1; return o; }, {});

  // ---------- split the whole text into item segments ----------
  function segments(text) {
    var t = ' ' + text + ' ';
    // a new item starts after a price ("... 17 שקל ו טי רקס ...") or at a line break / ; / "ועוד" / "וגם"
    t = t.replace(/(\d+(?:\.\d+)?\s*(?:שקלים|שקל|ש"ח|ש״ח|שח|₪|nis)(?=[\s,.]|$)(?:\s*(?:ליחידה|ליח׳|ליח'|ליח|לקרטון|לשרוול|לטיובה|לק"ג|לק״ג|לפח|לדלי))?)\s*(?:,|\.|ו(?=\s)|ו-)?\s*/g, '$1\n');
    t = t.replace(/\s(?:ועוד|וגם|בנוסף|שורה הבאה|פריט הבא)\s/g, '\n').replace(/(^|\s)(?:ו?אני\s+רוצה|ו?אנחנו\s+רוצים|ו?תוסיף|ו?תוסיפי|ו?צריך\s+גם|ו?תכין\s+גם|ו?תכיני\s+גם)(?=\s)/g, '\n').replace(/[;•]/g, '\n');
    return t.split(/\n+/).map(function (s) { return s.replace(/^[\s,.]+|[\s,.]+$/g, '').replace(/^(ו-|ו\s+)/, '').trim(); }).filter(function (s) { return s && /[א-תa-z]/i.test(s); });
  }

  var QTY_RE = /(\d+(?:[.,]\d+)?)\s*(יחידות|יחידה|יח׳|יח'|יח\b|יח|קרטונים|קרטון|ארגזים|ארגז|שרוולים|טיובות|שפופרות|פחים|דליים|גלילים|גליל|רולים|ק"ג|ק״ג|קג|קילו|מטר|מטרים|מ׳|ליטר|ליטרים|משטחים|משטח|פלטות|לוחות|לוח|יריעות|יריעה|שקים|שקיות|שק|גלונים)/;
  var QTY_COUNT_RE = /(\d+(?:[.,]\d+)?)\s*(יחידות|יחידה|יח׳|יח'|יח|קרטונים|קרטון|ארגזים|ארגז|שרוולים|טיובות|שפופרות|פחים|דליים|גלילים|גליל|רולים|משטחים|משטח|פלטות|לוחות|לוח|יריעות|יריעה|שקים|שקיות|שק|גלונים)(?=[\s,.]|$)/;
  var PRICE_RE = /(\d+(?:[.,]\d+)?)\s*(?:שקלים|שקל|ש"ח|ש״ח|שח|₪|nis)(?=[\s,.]|$)(?:\s*(ליחידה|ליח׳|ליח'|ליח|לקרטון|לשרוול|לטיובה|לק"ג|לק״ג|לפח|לדלי))?/i;
  function unitOf(w) {
    if (/קרטו[נן]|ארגז/.test(w)) return 'קרטון'; if (/ק"ג|ק״ג|קג|קילו/.test(w)) return 'ק״ג'; if (/מטר|מ׳/.test(w)) return 'מ׳';
    if (/גליל|רול/.test(w)) return 'גליל'; if (/ליטר/.test(w)) return 'ליטר'; if (/משטח/.test(w)) return 'משטח'; return 'יח׳';
  }
  function num(s) { return Number(String(s).replace(',', '.')); }

  function parseSegment(seg, idx) {
    var s = ' ' + seg + ' ', flags = [];
    var qty = null, unit = 'יח׳', price = null, priceFor = '';
    var m = s.match(PRICE_RE); if (m) { price = num(m[1]); priceFor = m[2] || ''; s = s.replace(m[0], ' '); }
    if (price === null) { m = s.match(/(?:מחיר|במחיר)\s*:?\s*(\d+(?:[.,]\d+)?)/); if (m) { price = num(m[1]); s = s.replace(m[0], ' '); } }
    if (price === null) { m = s.match(/(^|\s)ב-?\s?(\d+(?:\.\d+)?)(?=\s|$)/); if (m) { price = num(m[2]); s = s.replace(m[0], ' '); flags.push('priceGuess'); } }
    // count units first ("10 יחידות"), weight / length only when no count was said ("טי רקס 15 קילו 10 יחידות" = 10 units of the 15 kg pack)
    m = s.match(QTY_COUNT_RE) || s.match(QTY_RE);
    if (m) { qty = num(m[1]); unit = unitOf(m[2]); s = s.replace(m[0], ' '); var pk = packOf(m[2]); if (pk) s += ' ' + m[2]; }
    if (qty === null) { m = s.match(/(?:כמות|כ-|בכמות)\s*:?\s*(\d+(?:[.,]\d+)?)/); if (m) { qty = num(m[1]); s = s.replace(m[0], ' '); } }
    // volume / weight that describes the PACK (600 מ"ל, 15 ק"ג) – not quantity
    var size = sizeOf(s); if (size) s = s.replace(/(\d+(?:\.\d+)?)\s*(?:ml|מ"ל|מ״ל|מל|ליטר|kg|ק"ג|ק״ג|קג|קילו|mm|ממ|מ"מ|מ״מ|מילימטרים|מילימטר|מילים)(?=[\s,.]|$)/i, ' ');
    if (/(^|\s)(ה|מה)?קטנ(ה|ים|ות)?(?=\s|$)|(^|\s)(ה)?קטן(?=\s|$)/.test(s)) flags.push('small');
    // bare numbers that are left: standalone numbers (not glued to letters like PU42)
    var cols = colorsOf(s), color = cols.length === 1 ? cols[0] : '', pack = packOf(s);
    if (cols.length > 1) flags.push('multiColor:' + cols.join('/'));
    // drop whole words that are a colour or a packaging ("לבן", "טיובות", "בשרוול")
    s = stripColors(s);
    s = ' ' + s.split(/\s+/).filter(function (w) { return !(w && packOf(w)); }).join(' ') + ' ';
    s = s.replace(/(^|\s)(כהה|בהיר|בהירה)(?=\s|$)/g, ' ');
    // bare numbers that are left; a number right after a product word is a model number ("סודפלקס 42", "דאוסיל 813") – not quantity
    var bare = [], words = s.trim().split(/\s+/);
    for (var wi = 0; wi < words.length; wi++) {
      if (!/^\d+(?:\.\d+)?$/.test(words[wi])) continue;
      var prev = wi > 0 ? nz(words[wi - 1]) : '';
      if (prev && !STOP[prev] && !/^\d/.test(prev)) continue;
      bare.push(words[wi]);
    }
    if (qty === null && price === null && bare.length >= 2) {
      // "360 17" → quantity then price; a model number (40, 42, 813…) right after a product word stays in the name
      price = num(bare[bare.length - 1]); qty = num(bare[bare.length - 2]);
      s = s.replace(new RegExp('(^|\\s)' + bare[bare.length - 1].replace('.', '\\.') + '(?=\\s|$)'), ' ').replace(new RegExp('(^|\\s)' + bare[bare.length - 2].replace('.', '\\.') + '(?=\\s|$)'), ' ');
      flags.push('qtyGuess', 'priceGuess');
    } else if (qty === null && bare.length >= 1 && price !== null) {
      qty = num(bare[bare.length - 1]); s = s.replace(new RegExp('(^|\\s)' + bare[bare.length - 1].replace('.', '\\.') + '(?=\\s|$)'), ' '); flags.push('qtyGuess');
    } else if (price === null && bare.length >= 1 && qty !== null) {
      price = num(bare[bare.length - 1]); s = s.replace(new RegExp('(^|\\s)' + bare[bare.length - 1].replace('.', '\\.') + '(?=\\s|$)'), ' '); flags.push('priceGuess');
    }
    if (size && qty !== null && size.u === 'kg' && unit === 'ק״ג' && qty === size.n) { size = null; }   // "40 ק"ג" was the quantity
    var toks = nz(s).split(' ').filter(function (t) {
      if (!t || STOP[t]) return false;
      if (packOf(t)) return false;
      if (/^(כהה|בהיר)$/.test(t)) return false;
      return true;
    });
    if (!toks.length && pack) toks = [nz(pack)];
    if (unit === 'קרטון') flags.push('carton');
    if (priceFor && !/ליח/.test(priceFor)) flags.push('priceFor:' + priceFor);
    if (unit !== 'יח׳' && /ליח/.test(priceFor)) flags.push('unitMismatch');
    return { idx: idx, said: seg.trim(), toks: toks, qty: qty, unit: unit, price: price, color: color, pack: pack, size: size, flags: flags };
  }

  function wscore(it, t) {
    var pt = ph(t);
    if (it.w.indexOf(t) >= 0) return 8;
    for (var i = 0; i < it.w.length; i++) if (it.w[i].indexOf(t) === 0) return 5;
    if (t.length >= 3 && it.n.indexOf(t) >= 0) return 3;
    if (pt.length >= 3 && it.p.indexOf(pt) >= 0) return 2;
    return 0;
  }
  function scoreItem(it, toks) {
    var sc = 0, miss = 0;
    for (var k = 0; k < toks.length; k++) {
      var t = toks[k], pt = ph(t);
      var pre = function (w) { return w.indexOf(t) === 0; };
      var r1 = wscore(it, t);
      if (!r1 && /^ו./.test(t)) r1 = wscore(it, t.slice(1));
      if (!r1) {   // without a prefix (מהלוחות, לבידוד) and/or plural ending (לוחות → לוח)
        var bare = t.replace(/^(ומה|מה|וה|ה|ל|ב|מ|ש)(?=.{3,})/, ''), tries = [bare, t.replace(/(ות|ים)$/, ''), bare.replace(/(ות|ים)$/, '')];
        for (var q = 0; q < tries.length && !r1; q++) if (tries[q] !== t && tries[q].length >= 2) r1 = wscore(it, tries[q]);
      }
      if (r1) sc += r1; else miss++;
    }
    return { sc: sc, miss: miss };
  }
  // try the words as said and with letter+number glued ("pu 42" → "pu42", "טי רקס" → "טירקס")
  function variants(toks) {
    var v = [toks], g = [];
    for (var i = 0; i < toks.length; i++) {
      if (i + 1 < toks.length && ((/^[a-zא-ת]+$/.test(toks[i]) && /^\d+[a-z]*$/.test(toks[i + 1])) || (toks[i].length <= 2 && /^[א-ת]+$/.test(toks[i]) && /^[א-ת]+$/.test(toks[i + 1])))) { g.push(toks[i] + toks[i + 1]); i++; }
      else g.push(toks[i]);
    }
    if (g.join(' ') !== toks.join(' ')) v.push(g);
    return v;
  }

  function matchLine(L, idx) {
    if (!L.toks.length) return { state: 'none', cands: [], why: 'לא נאמר שם מוצר' };
    var best = -1, res = [];
    variants(L.toks).forEach(function (toks) {
      for (var i = 0; i < idx.length; i++) {
        var it = idx[i], r = scoreItem(it, toks);
        var allowMiss = toks.length >= 3 ? 1 : 0;
        if (r.miss > allowMiss && r.sc < 8) continue;
        var sc = r.sc - r.miss * (r.miss > allowMiss ? 2 : 6);
        res.push([sc, it, r.miss]);
        if (sc > best) best = sc;
      }
    });
    if (res.some(function (r) { return r[2] === 0; })) { res = res.filter(function (r) { return r[2] === 0; }); best = Math.max.apply(null, res.map(function (r) { return r[0]; })); }
    if (!res.length || best < 5) return { state: 'none', cands: [], why: 'המוצר לא זוהה ברשימת המק״טים' };
    res.sort(function (a, b) { return b[0] - a[0]; });
    var seen = {}, top = res.filter(function (r) { return r[0] >= best - 1; }).map(function (r) { return r[1]; }).filter(function (it) { if (seen[it.sku]) return false; seen[it.sku] = 1; return true; });
    var fams = {}; top.forEach(function (it) { fams[it.fam] = 1; });
    var minMiss = Math.min.apply(null, res.map(function (r) { return r[2]; }));
    function famsAll(c, all) { var o = c.slice(); all.forEach(function (it) { if (o.indexOf(it) < 0) o.push(it); }); return o.slice(0, 200); }
    var all = top.slice();
    // colour
    var colorsAvail = {}; all.forEach(function (it) { if (it.color) colorsAvail[it.color] = 1; });
    var c = all;
    if (L.color) {
      c = all.filter(function (it) { return it.color === L.color; });
      if (!c.length) return { state: 'nocolor', cands: all, why: 'אין ' + L.color + ' במוצר הזה. צבעים שיש: ' + (Object.keys(colorsAvail).join(', ') || '—') };
    }
    // packaging / size
    if (L.pack && c.some(function (it) { return it.pack; })) { var p = c.filter(function (it) { return it.pack === L.pack; }); if (p.length) c = p; else return { state: 'choose', cands: c, why: 'אין ' + L.pack + (L.color ? ' ב' + L.color : '') + ' במוצר הזה – בחרו מהאריזות שיש' }; }
    if ((L.flags || []).indexOf('small') >= 0 && c.length > 1) { var sm = c.filter(function (it) { return /-S$/i.test(it.sku); }); if (sm.length === 1) c = sm; }
    if (L.size) { var z = c.filter(function (it) { return it.size && it.size.u === L.size.u && Math.abs(it.size.n - L.size.n) <= Math.max(10, L.size.n * 0.05); }); if (z.length) c = z; else if (c.length) return { state: 'choose', cands: c, why: 'אין אריזה של ' + (L.size.u === 'kg' ? L.size.n + ' ק״ג' : L.size.n + ' מ״ל') + ' – בחרו מהאריזות שיש' }; }
    var multi = (L.flags || []).filter(function (f) { return /^multiColor:/.test(f); })[0];
    if (multi) return { state: 'choose', cands: c.length ? c : all, why: 'נאמרו כמה צבעים (' + multi.split(':')[1] + ') – בחרו את הנכון' };
    if (c.length === 1) {
      var pk = c[0], whyNot = '';
      // "ok" only when nothing is in doubt: one product family, every word recognised, a clear colour in the catalogue
      // same model number in another product of the same brand prefix (DW-813 vs DW-813C) → ask
      var nums = L.toks.filter(function (t) { return /^\d+$/.test(t); }), pre = pk.sku.split('-')[0].toLowerCase();
      var twins = nums.length ? idx.filter(function (it) { return it.fam !== pk.fam && it.sku.split('-')[0].toLowerCase() === pre && nums.every(function (t) { return it.w.indexOf(t) >= 0; }); }) : [];
      if (twins.length) { all = all.concat(twins.filter(function (t) { return all.indexOf(t) < 0; })); whyNot = 'יש עוד מוצר עם אותו מספר (' + twins[0].sku + ') – בדקו שזה המוצר הנכון'; }
      else if (Object.keys(fams).length > 1) whyNot = 'יש כמה מוצרים דומים (' + Object.keys(fams).length + ') – בדקו שזה המוצר הנכון';
      else if (minMiss > 0) { var unk = L.toks.filter(function (t) { return !scoreItem(pk, [t]).sc; }); whyNot = 'לא הבנתי את המילים: ' + unk.join(', ') + ' – בדקו שזה המוצר הנכון (⭐ = הכי מתאים)'; }
      else if (pk.mixed) whyNot = 'בתיאור בסאפ מופיעים כמה צבעים – בדקו את הצבע';
      else if (L.color && pk.color !== L.color) whyNot = 'הצבע במק״ט לא ברור – בדקו';
      if (!whyNot) return { state: 'ok', cands: c, pick: pk, why: '' };
      return { state: 'choose', cands: famsAll(c, all), why: whyNot };
    }
    var why = Object.keys(fams).length > 1 ? 'יש כמה מוצרים שמתאימים – בחרו את הנכון' : (!L.color && Object.keys(colorsAvail).length > 1 ? 'לא נאמר צבע – בחרו' : 'יש כמה אריזות – בחרו');
    return { state: 'choose', cands: c.slice(0, 200), why: why };
  }

  function parse(text, data, idxCache) {
    var idx = idxCache || buildIndex(data);
    var t = String(text || '');
    SPOKEN.forEach(function (r) { t = t.replace(r[0], r[1]); });
    t = wordsToDigits(t);
    t = t.replace(/₪\s*(\d)/g, '$1 שקל ').replace(/(\d{1,3}),(\d{3})(?!\d)/g, '$1$2').replace(/(\d{1,3}),(\d{3})(?!\d)/g, '$1$2');
    t = t.replace(/(\d+(?:\.\d+)?)\s*(שקלים|שקל|ש"ח|ש״ח)\s+וחצי/g, function (m, n) { return (Number(n) + 0.5) + ' שקל'; });
    t = t.replace(/(פלוס|כולל|לא כולל|בלי|\+)\s*מע"?״?מ|מע"מ|מע״מ|(^|\s)נטו(?=\s|$)|תודה רבה|תודה|זה הכל|זהו(?=\s|$)/g, ' ');
    var segs = segments(t);
    var out = [];
    segs.forEach(function (sg, i) {
      var L = parseSegment(sg, i), prev = out[out.length - 1];
      // numbers without a product ("…17 שקל | 360 יחידות") belong to the line before; words without numbers are a note, never a new line
      if (!L.toks.length) { if (prev) { if (prev.qty === null && L.qty !== null) { prev.qty = L.qty; prev.unit = L.unit; } if (prev.price === null && L.price !== null) prev.price = L.price; prev.said += ' ' + L.said; } return; }
      if (L.qty === null && L.price === null && !prev) return;
      if (L.qty === null && L.price === null && prev) { prev.note = ((prev.note || '') + ' ' + L.said).trim(); prev.said += ' ' + L.said; return; }
      var m = matchLine(L, idx);
      L.state = m.state; L.cands = m.cands; L.pick = m.pick || null; L.why = m.why;
      out.push(L);
    });
    return out;
  }

  // short list of real SKUs for the AI model: every SKU of the products the words point to (best first), max ~180
  function candidates(text, data, idxCache, max) {
    var idx = idxCache || buildIndex(data); max = max || 180;
    var t = String(text || ''); SPOKEN.forEach(function (r) { t = t.replace(r[0], r[1]); }); t = wordsToDigits(t);
    var toks = nz(stripColors(t)).split(' ').filter(function (w) { return w && w.length >= 2 && !STOP[w] && !/^\d+(\.\d+)?$/.test(w) && !packOf(w); });
    var famScore = {};
    idx.forEach(function (it) {
      var sc = 0;
      toks.forEach(function (tk) { var r = wscore(it, tk); if (!r && /^ו./.test(tk)) r = wscore(it, tk.slice(1));
        if (!r) { var bare = tk.replace(/^(ומה|מה|וה|ה|ל|ב|מ|ש)(?=.{3,})/, ''); [bare, tk.replace(/(ות|ים)$/, ''), bare.replace(/(ות|ים)$/, '')].forEach(function (x) { if (!r && x !== tk && x.length >= 2) r = wscore(it, x); }); }
        if (r >= 5) sc += r; });   // only real word matches count (not weak sound-alikes)
      if (sc > (famScore[it.fam] || 0)) famScore[it.fam] = sc;
    });
    var fams = Object.keys(famScore).filter(function (f) { return famScore[f] >= 8; }).sort(function (a, b) { return famScore[b] - famScore[a]; });
    var out = [];
    for (var i = 0; i < fams.length && out.length < max; i++) idx.forEach(function (it) { if (it.fam === fams[i] && out.length < max) out.push(it); });
    return out;
  }

  // the whole product list for the AI model: "number|name [nicknames] {description}" – one line per product
  function familyCatalog(data, idxCache) {
    var idx = idxCache || buildIndex(data), al = {}, order = [], by = {};
    (data && data.prods || []).forEach(function (p) { al[p.p] = p.a || ''; });
    idx.forEach(function (it) { if (!by[it.fam]) { by[it.fam] = []; order.push(it.fam); } by[it.fam].push(it); });
    var rows = order.map(function (f, i) {
      var a = by[f], c = a[0], name = String(c.prod || c.h || c.d).replace(/\s*–\s*מפרט.*$/, '');
      // short: nicknames that add something beyond the name, and a short description only when the name alone says little
      var nl = nz(name), nick = String(al[c.prod] || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x && nl.indexOf(nz(x)) < 0; }).slice(0, 4).join(',');
      var desc = name.length < 18 || !c.prod ? ' {' + c.d.slice(0, 32) + '}' : '';
      var snd = data && data.sounds && data.sounds[f] ? data.sounds[f].slice(0, 6).join(',') : '';
      if (snd) nick = nick ? nick + ',' + snd : snd;
      return [i, name + (nick ? ' [' + nick + ']' : '') + desc];
    });
    return { rows: rows, fams: order };
  }
  // inside one product: pick the SKU by the colour / packaging / size words – returns the list best-first and whether exactly one fits
  function pickInFamily(fam, color, packText, idxCache, data) {
    var idx = idxCache || buildIndex(data), all = idx.filter(function (it) { return it.fam === fam; });
    var c = all, why = '';
    var cols = colorsOf(color || '');
    if (cols.length === 1) { var cc = c.filter(function (it) { return it.color === cols[0]; }); if (cc.length) c = cc; else if (all.some(function (it) { return it.color; })) why = 'אין ' + cols[0] + ' במוצר הזה – בחרו צבע'; }
    else if (cols.length > 1) why = 'נאמרו כמה צבעים – בחרו';
    var pk = packOf(packText || '');
    if (pk && c.some(function (it) { return it.pack; })) { var pp = c.filter(function (it) { return it.pack === pk; }); if (pp.length) c = pp; else why = why || ('אין ' + pk + ' – בחרו אריזה'); }
    var z = sizeOf(packText || '');
    if (z) { var zz = c.filter(function (it) { return it.size && it.size.u === z.u && Math.abs(it.size.n - z.n) <= Math.max(10, z.n * 0.05); }); if (zz.length) c = zz; }
    if (/קטן/.test(packText || '') && c.length > 1) { var sm = c.filter(function (it) { return /-S$/i.test(it.sku); }); if (sm.length === 1) c = sm; }
    if (!why && c.length > 1) {
      var colsLeft = {}; c.forEach(function (it) { if (it.color) colsLeft[it.color] = 1; });
      why = !cols.length && Object.keys(colsLeft).length > 1 ? 'לא נאמר צבע – בחרו' : 'יש כמה אריזות/גדלים – בחרו';
    }
    if (c.length === 1 && c[0].mixed && !why) why = 'בתיאור בסאפ כמה צבעים – בדקו';
    var rest = all.filter(function (it) { return c.indexOf(it) < 0; });
    return { list: c.concat(rest), unique: c.length === 1 && !why, why: why };
  }

  var api = { parse: parse, candidates: candidates, familyCatalog: familyCatalog, pickInFamily: pickInFamily, packOf: packOf, sizeOf: sizeOf, buildIndex: buildIndex, nz: nz, colorOf: colorOf, colorsOf: colorsOf, packOf: packOf, wordsToDigits: wordsToDigits, segments: segments };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DvOrder = api;
})(typeof window !== 'undefined' ? window : this);
