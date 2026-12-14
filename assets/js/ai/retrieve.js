/* Ask Me retrieval. Searches assets/ai/kb-index.json with BM25, no model needed.
   Works in the browser (window.AIRetrieve) and in Node (module.exports).

   Optional embeddings: when window.AIEmbed is ready, searchAsync ranks by reciprocal rank
   fusion of the BM25 and cosine rankings, and confident() also checks cosine similarity.
   Without it, everything is BM25 alone. Expected shape:
     AIEmbed.ready            true once the model and chunk vectors are loaded
     AIEmbed.embed(text)      Promise of a vector for the query
     AIEmbed.vector(chunkId)  the stored vector for a chunk, or null */
(function (root) {
  // ---------- tuning ----------
  // Tuned on .claude/ai-test-questions.txt and .claude/ai-test-reworded.txt.

  const K1 = 1.2, B = 0.75, TITLE_WEIGHT = 2;

  // BM25: the top hit is confident when it scores at least MIN_SCORE (MIN_SCORE_SKILL when the
  // question names a skill in the index) and covers at least MIN_COVERAGE of the question's
  // search words. Off-topic questions score under 4.
  const MIN_SCORE = 6;
  const MIN_SCORE_SKILL = 4.5;
  const MIN_COVERAGE = 0.5;

  // With embeddings, each chunk scores 1/(RRF_K + its BM25 rank) + 1/(RRF_K + its cosine rank),
  // counting only the top RRF_DEPTH of each ranking. "Top cosine" is the best cosine of any chunk.
  // Confident when it is at least MIN_COSINE, or when BM25 alone is confident and it is at least
  // COSINE_FLOOR. Below COSINE_FLOOR the cosines are noise ("what have you changed your mind
  // about" scores 0.07 against its own answer), so ranking falls back to BM25, and confidence
  // to BM25 with every search word matched.
  const RRF_K = 60;
  const RRF_DEPTH = 20;
  const MIN_COSINE = 0.45;
  const COSINE_FLOOR = 0.25;

  // Fused scores this close to the best count as a tie. Ties between chunks of the same project
  // or role as the top hit go to the chunk whose heading (its title and any short label lines,
  // like "What went wrong and how I fixed it.") shares the most words with the question.
  // Chunks from other sections don't take part: "pregnancy risk" shouldn't pick Evacuation Risk
  // Assessment over Maternal Health because of one shared title word.
  const NEAR_TIE = 0.002;

  // Query expansion: a question using the phrase on the left also searches for the words on
  // the right. Both count, so "app" still finds "the app ran out of memory".
  const SYNONYMS = {
    'llm': 'generative ai',
    'llms': 'generative ai',
    'large language model': 'generative ai',
    'large language models': 'generative ai',
    'chatgpt': 'generative ai',
    'software': 'tool',
    'app': 'tool',
    'apps': 'tool',
    'platform': 'tool',
    'learn': 'pick up',
  };

  const STOP = new Set((
    'a an and are as at be been but by can could did do does doing for from had has have how i ' +
    'if in into is it its me my of on or our so than that the their them then there these they ' +
    'this to was we were what when where which who whom why will with would you your yours ' +
    'about tell explain describe please any some much many most more just also'
  ).split(' '));

  // Light stemming. It only has to be consistent: "used", "uses" and "use" all become "us".
  function stem(w) {
    if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
    else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
    else if (w.length > 4 && w.endsWith('ly')) w = w.slice(0, -2);
    else if (w.length > 4 && /(s|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith('s')) w = w.slice(0, -1);
    if (w.length > 4 && /([^aeiou])\1$/.test(w)) w = w.slice(0, -1); // modelling -> model
    if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
    return w;
  }

  function words(text) {
    return String(text).toLowerCase()
      .replace(/c#/g, 'csharp').replace(/['’]s\b/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  }

  function terms(text) {
    return words(text).filter(w => !STOP.has(w)).map(stem);
  }

  // ---------- BM25 ----------

  const cache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function prepare(index) {
    if (cache && cache.has(index)) return cache.get(index);
    const docs = index.chunks.map(c => {
      const tf = new Map();
      const add = (t, n) => tf.set(t, (tf.get(t) || 0) + n);
      const title = terms(c.title), body = terms(c.text);
      title.forEach(t => add(t, TITLE_WEIGHT));
      body.forEach(t => add(t, 1));
      return { chunk: c, tf, len: title.length * TITLE_WEIGHT + body.length };
    });
    const df = new Map();
    docs.forEach(d => d.tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
    const avg = docs.reduce((s, d) => s + d.len, 0) / Math.max(docs.length, 1);
    const prepared = { docs, df, avg, N: docs.length };
    if (cache) cache.set(index, prepared);
    return prepared;
  }

  // The question's search words as groups: each word with the synonym words it brings in.
  // A group counts once towards coverage when any of its words is found.
  function queryGroups(query) {
    const groups = new Map(terms(query).map(t => [t, new Set([t])]));
    const low = ' ' + words(query).join(' ') + ' ';
    for (const [phrase, extra] of Object.entries(SYNONYMS)) {
      if (!low.includes(' ' + phrase + ' ')) continue;
      const own = terms(phrase);
      const key = own.find(t => groups.has(t)) || own[0];
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, new Set([key]));
      terms(extra).forEach(t => groups.get(key).add(t));
    }
    return [...groups.values()];
  }

  // The question with its synonyms appended, for embedding
  function expand(query) {
    const low = ' ' + words(query).join(' ') + ' ';
    const extra = Object.entries(SYNONYMS).filter(([phrase]) => low.includes(' ' + phrase + ' ')).map(([, e]) => e);
    return extra.length ? `${query} (${[...new Set(extra)].join(', ')})` : query;
  }

  function bm25(index, query) {
    const { docs, df, avg, N } = prepare(index);
    const groups = queryGroups(query);
    const q = [...new Set(groups.flatMap(g => [...g]))];
    return docs.map(d => {
      let score = 0;
      for (const t of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const idf = Math.log(1 + (N - df.get(t) + 0.5) / (df.get(t) + 0.5));
        score += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.len / avg));
      }
      const hit = groups.filter(g => [...g].some(t => d.tf.has(t))).length;
      return { chunk: d.chunk, score, bm25: score, coverage: groups.length ? hit / groups.length : 0 };
    });
  }

  // A chunk's title plus its short label lines ("What went wrong and how I fixed it.")
  function headingTerms(chunk) {
    const labels = chunk.text.split('\n').map(l => l.trim())
      .filter(l => l && l.length < 60 && !/^([-*•]|\d+\.)\s/.test(l) && /[.:]$/.test(l));
    return new Set(terms([chunk.title, ...labels].join(' ')));
  }

  // Among fused hits within NEAR_TIE of the best, put the best heading match first
  function breakTies(ranked, query) {
    if (ranked.length < 2) return ranked;
    const section = c => (c.path[0] === 'Work projects' ? c.path.slice(0, 2) : c.path.slice(0, 1)).join(' › ');
    const top = section(ranked[0].chunk);
    const tied = ranked.filter(h => ranked[0].score - h.score <= NEAR_TIE && section(h.chunk) === top);
    if (tied.length < 2) return ranked;
    const want = new Set(queryGroups(query).flatMap(g => [...g]));
    const overlap = h => [...headingTerms(h.chunk)].filter(t => want.has(t)).length;
    const best = tied.reduce((a, b) => (overlap(b) > overlap(a) ? b : a));
    return [best, ...ranked.filter(h => h !== best)];
  }

  function rank(hits, k) {
    return hits.filter(h => h.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
  }

  function cosine(a, b) {
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    return na && nb ? dot / Math.sqrt(na * nb) : 0;
  }

  function embedder() {
    // globalThis so a Node test can install one; in the browser it is window
    const E = (root && root.AIEmbed) || (typeof globalThis !== 'undefined' && globalThis.AIEmbed);
    return E && E.ready && typeof E.embed === 'function' && typeof E.vector === 'function' ? E : null;
  }

  // Reciprocal rank fusion. Every hit also gets its cosine and the best cosine of any chunk
  // (topCosine), which confident() reads.
  function fuse(hits, qv, E) {
    for (const h of hits) {
      const v = E.vector(h.chunk.id);
      h.cosine = v ? cosine(qv, v) : 0;
      h.score = 0;
    }
    const byCosine = [...hits].sort((a, b) => b.cosine - a.cosine);
    const award = list => list.slice(0, RRF_DEPTH).forEach((h, i) => { h.score += 1 / (RRF_K + i + 1); });
    award(hits.filter(h => h.bm25 > 0).sort((a, b) => b.bm25 - a.bm25));
    award(byCosine);
    const topCosine = byCosine.length ? byCosine[0].cosine : 0;
    hits.forEach(h => { h.topCosine = topCosine; });
    return hits;
  }

  // Synchronous: BM25 alone, or fused when a query vector is passed in and AIEmbed is ready.
  function search(index, query, k = 5, queryVector) {
    const hits = bm25(index, query);
    const E = queryVector && embedder();
    if (!E) return rank(hits, k);
    fuse(hits, queryVector, E);
    // No chunk is close in meaning, so the cosine ranking is noise: rank by BM25 alone.
    if (hits.length && hits[0].topCosine < COSINE_FLOOR) {
      hits.forEach(h => { h.score = h.bm25; });
      return rank(hits, k);
    }
    return breakTies(rank(hits, Infinity), query).slice(0, k);
  }

  // Embeds the query first when AIEmbed is ready; otherwise the same as search.
  async function searchAsync(index, query, k = 5) {
    const E = embedder();
    if (!E) return search(index, query, k);
    try {
      return search(index, query, k, await E.embed(expand(query)));
    } catch (e) {
      return search(index, query, k);
    }
  }

  function bm25Confident(top, index, query) {
    if (!top || top.coverage < MIN_COVERAGE) return false;
    if (top.bm25 >= MIN_SCORE) return true;
    return !!index && top.bm25 >= MIN_SCORE_SKILL && skillLookup(index, query).length > 0;
  }

  // Pass index and query: they allow the lower bar for questions that name a known skill, and
  // with embeddings they give the BM25-only ranking to check. Results from BM25 alone carry no
  // cosine and are judged exactly as before.
  function confident(results, index, query) {
    const top = results[0];
    if (!top) return false;
    if (top.topCosine === undefined) return bm25Confident(top, index, query);
    // Every search word has to match: "weather in Brisbane today" covers 2 of 3 and is off-topic.
    if (top.topCosine < COSINE_FLOOR) return top.coverage >= 1 && bm25Confident(top, index, query);
    if (top.topCosine >= MIN_COSINE) return true;
    return bm25Confident(index ? rank(bm25(index, query), 1)[0] : top, index, query);
  }

  // ---------- skills ----------

  const TIER_RANK = { strong: 3, worked: 2, briefly: 1 };
  const ALIASES = {
    'scikit-learn': ['sklearn'],
    'microsoft fabric': ['fabric'],
    'tensorflow lite': ['tensorflow', 'tflite'],
    'hugging face transformers': ['huggingface'],
    'openai api': ['openai'],
    'nlp': ['natural language processing'],
  };

  // Lower case, no spaces or punctuation, each word stemmed as for search: "Power BI" and
  // "PowerBI" both give "powerbi", and "Reading and reproducing" matches "read and reproduce".
  // A skill is matched against whole words only, so "R" never matches inside another word.
  const squash = t => words(t).map(stem).join('');

  // "AWS EC2, S3, CloudFront" -> the whole string, AWS EC2, S3, CloudFront, AWS, EC2.
  // Returns [squashed, label] pairs; an alias keeps the label of the name it stands for.
  function names(skill) {
    const out = [skill];
    const inner = (skill.match(/\(([^)]*)\)/) || [])[1];
    // Bracketed examples only count when they're names: "(RAG)" yes, "(limits, privacy, bias)" no
    if (inner) out.push(...inner.split(',').map(s => s.trim()).filter(s => /[A-Z0-9]/.test(s)));
    for (const part of skill.replace(/\([^)]*\)/, '').split(',').map(s => s.trim()).filter(Boolean)) {
      out.push(part);
      // "and" halves count when specific: two or more words, an acronym or brand, or written lower case
      for (const p of part.split(/\s+and\s+/).map(s => s.trim())) {
        if (p.includes(' ') || /.[A-Z0-9#]/.test(p) || /^[a-z]/.test(p)) out.push(p);
      }
      const ws = part.split(/\s+/);
      if (ws.length > 1 && /^[A-Z0-9]{2,}$/.test(ws[0])) out.push(ws[0], ws.slice(1).join(' '));
    }
    const pairs = out.map(n => [squash(n), n]);
    for (const n of out) for (const a of ALIASES[n.toLowerCase()] || []) pairs.push([squash(a), n]);
    return pairs.filter(([k]) => k);
  }

  // Every run of 1 to GRAM_WORDS consecutive words in the text, squashed. The longest skill
  // name, "Requirements gathering and stakeholder work", is 5 words.
  const GRAM_WORDS = 6;
  function grams(text) {
    const ws = words(text).map(stem);
    const out = new Set();
    for (let i = 0; i < ws.length; i++) {
      let g = '';
      for (let n = 0; n < GRAM_WORDS && i + n < ws.length; n++) { g += ws[i + n]; out.add(g); }
    }
    return out;
  }

  // A one-letter name ("R", "C") counts only as a capital letter on its own, not in "R&D" or "C++"
  const letter = (text, k) => new RegExp(`(^|[^\\w&+#])${k.toUpperCase()}(?![\\w&+#])`).test(text);

  // Every skill entry named in the text, one per source, highest tier first.
  // name is the longest form of the skill the text used: "Power BI" for "Power BI, DAX, Power Query".
  function skillLookup(index, text) {
    const have = grams(text);
    const out = [];
    for (const s of index.skills || []) {
      const hit = names(s.skill).filter(([k]) => have.has(k) && (k.length > 1 || letter(text, k)))
        .sort((a, b) => b[0].length - a[0].length)[0];
      if (hit) out.push({ skill: s.skill, name: hit[1], tier: s.tier, source: s.source });
    }
    return out.sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier]);
  }

  // ---------- boundaries ----------

  const BOUNDARY = [
    // salary, rates and pay
    /\b(salary|salaries|remuneration|compensation|wage)\b/,
    /\b(your|day|hourly|daily|contract|contractor)\s+rates?\b/,
    /\bwhat (do|would) you charge\b/,
    /\b(pay|paid|earn)\b.*\b(expect\w*|range|band|want|need|looking)\b/,
    /\b(expect\w*|want|need|looking)\b.*\b(pay|paid|earn|package)\b/,
    // notice, availability and start dates
    /\bnotice period\b|\bon notice\b|\bhow much notice\b/,
    /\bavailability\b|\b(are|is) (you|he) (currently |still )?available\b/,
    /\bstart date\b|\b(when|how soon) (can|could|would) (you|he) (start|begin|join)\b/,
    // why leaving
    /\bwhy\b.*\b(leav\w*|left|quit\w*)\b(?!\s+(out|off|behind))/,
    /\breasons? for (leaving|moving|quitting)\b/,
    // confidential
    /\b(confidential|nda|trade secrets?|internal (system|data|figure)s?)\b/,
    // commitments
    /\b(can|could|will|would) (you|he) (commit|agree|accept|sign|guarantee|promise)\b/,
    /\b(accept|take) (an|the|this|our|my) (offer|role|position|job|contract)\b/,
    /\b(schedule|book|set up|arrange) (an|a|the) (interview|call|meeting)\b/,
  ];

  // index is unused today; it's in the signature so boundaries from the KB can be added later
  function isBoundary(index, query) {
    const q = String(query).toLowerCase().replace(/’/g, "'");
    return BOUNDARY.some(r => r.test(q));
  }

  const AIRetrieve = {
    search, searchAsync, confident, skillLookup, isBoundary, terms, expand,
    MIN_SCORE, MIN_SCORE_SKILL, MIN_COVERAGE, RRF_K, RRF_DEPTH, MIN_COSINE, COSINE_FLOOR,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = AIRetrieve;
  else root.AIRetrieve = AIRetrieve;
})(typeof window !== 'undefined' ? window : this);
