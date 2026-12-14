/* Ask Me answers. Picks the rule engine, a skill summary or a knowledge base chunk for a question.
   Works in the browser (window.AIAnswer) and in Node (module.exports).

   const answer = AIAnswer.create({ P, KB, AskEngine, AIRetrieve, AIJobs });   (AIJobs optional)
   await answer(question)  ->  { text, from?, sendable? }
   answer.fixed(question)  ->  the same shape for the boundary check, greetings, contact, how
                               this chat works and the CV, or null when the question needs
                               retrieval. The on-device model (generate.js) only sees the nulls.
   answer.kind(question)   ->  'fixed', 'job' (a pasted job ad: see jobs.js),
                               'general' (a general question naming no skill or
                               project), 'general-skill' (a general question naming a skill)
                               or 'about' (everything else: a question about me)
   Answers built from the knowledge base also carry lead (the skill tier lines, if any) and
   body (the knowledge base text). generate.js rewrites body only. A 'general-skill' answer
   also carries skill, the skill's full name in the index ("Retrieval-augmented generation (RAG)").
   text is what's shown and spoken, and may contain markdown links. */
(function (root) {
  // Order: boundary check, then the rule engine for greetings, contact, how this chat works and
  // the CV, then the hand-written chip answers (unless the question is about a skill), then
  // general questions, skill questions, and retrieval from the knowledge base.
  const RULE_IDS = new Set(['contact', 'about_chat']);
  const CHIP_IDS = new Set(['hardest_decision', 'partner_offer']);
  const MAX_ANSWER = 600;
  // An answer shorter than this gets more of its section (see lengthen)
  const SHORT_ANSWER = 150;
  const MAX_SOURCES = 3;
  const SKILL_QUESTION_WORDS = 12;
  const TIER_TEXT = {
    strong: "I'm strong in this",
    worked: "I've worked with this",
    briefly: "I've worked with it briefly",
  };
  const GENERAL = /^\s*(what\s+(is|are)\b|what['’]?s\b|explain\b|define\b|how\s+does\b.*\bwork)/i;
  const PERSONAL = /\b(you|your|yours|proteek)\b/i;
  // Words that ask about a skill without adding a topic. A short question with at most one
  // other search word gets the tier summary; "Why did SEQ Transit AI move to AWS?" doesn't.
  const SKILL_WORDS = 'know experience used use using worked work familiar comfortable good level ' +
    'skill skills tool tools service services';
  const SKILL_EXTRA_WORDS = 1;
  const GENERAL_INTRO = "I haven't written a general explainer, but here's where I've used it:";
  // A line shorter than this with nothing after it is a heading or label, not an answer
  const SHORT_LINE = 60;

  // Drop trailing lines that end in ":" and trailing short lines that aren't list items.
  // A single line is left alone; the caller decides whether it can stand.
  function tidyEnd(text) {
    const lines = text.trim().split('\n');
    while (lines.length > 1) {
      const last = lines[lines.length - 1].trim();
      if (last && !last.endsWith(':') && (/^([-*•]|\d+\.)\s/.test(last) || last.length >= SHORT_LINE)) break;
      lines.pop();
    }
    return lines.join('\n').trim();
  }

  // Sentences and lines, each with the whitespace before it, so joining them gives text back
  function split(text) {
    const pieces = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const end = (/[.!?]/.test(text[i]) && (i + 1 === text.length || /\s/.test(text[i + 1]))) ? i + 1
                : text[i + 1] === '\n' ? i + 1 : 0;
      if (end) { pieces.push(text.slice(start, end)); start = end; }
    }
    if (start < text.length) pieces.push(text.slice(start));
    return pieces;
  }

  // A sentence opening on one of these leans on the sentence before it: "...changed that."
  const REFERS_BACK = /^(?:[-*•]\s+)?(that|this|it|also|then|these|so)\b/i;

  // Sections whose chunks open on a topic sentence. Elsewhere a chunk can open on a label
  // ("Context and my role.") or partway through a list, so its first sentence isn't the point.
  const LEAD_SECTIONS = new Set(['Opinions', 'How I work, and how I learn']);

  // Whole sentences or lines up to max characters, in their original order. With lead, the first
  // sentence always comes first. The rest of the room goes to the sentences that mention the
  // most words from the question (the earliest, on a tie), then to the remaining ones in order.
  // A sentence that refers back brings the one before it, and a line ending in ":" brings the
  // line after it. Never ends on a heading or label.
  function trimToSentences(R, text, max, question = '', lead = false) {
    text = text.trim();
    if (lead && text.length <= max) return tidyEnd(text) || text;
    const pieces = split(text);

    const wanted = new Set(R.terms(question));
    // Words inside a link's URL don't count: "Maternal-Health" in a GitHub link isn't an answer
    const hitsIn = t => new Set(R.terms(t.replace(/\]\([^)]*\)/g, ']')).filter(w => wanted.has(w))).size;

    const chosen = new Set();
    const length = set => [...set].sort((a, b) => a - b).map(i => pieces[i]).join('').trim().length;
    // Piece i with everything it needs, or null when that doesn't fit
    function tryAdd(i) {
      const add = new Set(chosen);
      const need = [i];
      while (need.length) {
        const j = need.pop();
        if (add.has(j)) continue;
        add.add(j);
        if (j > 0 && REFERS_BACK.test(pieces[j].trim())) need.push(j - 1);
        if (j + 1 < pieces.length && pieces[j].trim().endsWith(':')) need.push(j + 1);
      }
      if (length(add) > max) return false;
      add.forEach(j => chosen.add(j));
      return true;
    }

    if (lead && !/^([-*•]|\d+\.)\s/.test(pieces[0].trim()) && !tryAdd(0)) {
      return text.slice(0, max).replace(/\s+\S*$/, '') + '…';
    }
    const byHits = pieces.map((p, i) => [i, hitsIn(p)]).filter(([, h]) => h > 0)
      .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    for (const [i] of byHits) tryAdd(i);
    // Fill on from the first chosen piece, closing gaps, so the answer reads as one passage
    const first = chosen.size ? Math.min(...chosen) : 0;
    for (let i = first; i < pieces.length; i++) if (!chosen.has(i) && !tryAdd(i)) break;
    if (!chosen.size) return text.slice(0, max).replace(/\s+\S*$/, '') + '…';

    // Pieces that weren't next to each other in the chunk are joined with a space, or a line
    // break when the later one started on its own line
    const order = [...chosen].sort((a, b) => a - b);
    let out = '';
    order.forEach((i, n) => {
      const p = pieces[i];
      out += n === 0 || order[n - 1] === i - 1 ? p : (/^\s*\n/.test(p) ? p : ' ' + p.trimStart());
    });
    return tidyEnd(out) || out.trim();
  }

  // "City of Gold Coast · Data Analyst · Jun 2025 to now" -> "City of Gold Coast"
  const shortSource = s => s.split(' · ')[0];

  function create({ P, KB, AskEngine, AIRetrieve: R, AIJobs: J = null }) {
    const EMAIL = (KB && KB.contact.email) || P.email;
    const trim = (text, max, question, lead) => trimToSentences(R, text, max, question, lead);

    // An answer under SHORT_ANSWER gets the sentences after it in its section (the chunk and any
    // other chunks split from the same heading), up to MAX_ANSWER. When it ends the section, the
    // sentences before it instead: a one-line chunk is often the tail of a longer section.
    // In a lead section the whole section is picked from again, so the answer keeps its opening.
    function lengthen(top, text, question) {
      if (text.length >= SHORT_ANSWER) return text;
      const path = top.path.join(' › ');
      const section = KB.chunks.filter(c => c.path.join(' › ') === path).map(c => c.text.trim()).join('\n\n');
      if (LEAD_SECTIONS.has(top.path[0])) return trim(section, MAX_ANSWER, question, true);
      let at = section.indexOf(text);
      if (at < 0) return text;
      const bullet = section.slice(0, at).match(/[-*•]\s+$/);
      if (bullet) at -= bullet[0].length;
      let out = section.slice(at, at + text.length + (bullet ? bullet[0].length : 0));
      for (const p of split(section.slice(at + out.length))) {
        if ((out + p).trim().length > MAX_ANSWER) break;
        out += p;
      }
      for (const p of split(section.slice(0, at)).reverse()) {
        if ((p + out).trim().length > MAX_ANSWER) break;
        out = p + out;
      }
      return tidyEnd(out).replace(/^[-*•]\s+/, '');
    }

    // The top chunk, carried on into the chunks after a short section overview
    function chunkAnswer(top, question) {
      let text = trim(top.text, MAX_ANSWER, question, LEAD_SECTIONS.has(top.path[0]));
      if (top.path.length === 1) {
        for (const c of KB.chunks.slice(KB.chunks.indexOf(top) + 1)) {
          if (c.path[0] !== top.path[0] || text.length > MAX_ANSWER / 2) break;
          text = trim(text + '\n\n' + c.text, MAX_ANSWER);
        }
      }
      return lengthen(top, text, question);
    }

    // Projects, roles and sections by name, so "How does SEQ Transit AI work?" isn't general
    const TITLES = KB ? [...new Set(KB.chunks.flatMap(c => c.path.slice(0, 2).map(shortSource)))]
      .map(t => t.toLowerCase()) : [];
    const isGeneral = q => GENERAL.test(q) && !PERSONAL.test(q) &&
      !TITLES.some(t => q.toLowerCase().includes(t));

    // The skills a short question asks about, or [] when it's about something more
    const filler = new Set(R.terms(SKILL_WORDS));
    function skillQuestion(question) {
      if (question.trim().split(/\s+/).length >= SKILL_QUESTION_WORDS) return [];
      const found = R.skillLookup(KB, question);
      const named = new Set(R.terms(found.map(s => s.name).join(' ')));
      const extra = R.terms(question).filter(t => !named.has(t) && !filler.has(t));
      return extra.length <= SKILL_EXTRA_WORDS ? found : [];
    }

    // One line per skill named, at its highest tier, listing only the sources at that tier.
    // Then the best chunk from any of those sources, or with topSourceOnly, from the first
    // skill's top source alone. intro goes above the skill lines.
    async function skillAnswer(question, found, { intro = '', topSourceOnly = false } = {}) {
      const bySkill = new Map();
      for (const s of found) {
        const key = s.name.toLowerCase();
        const g = bySkill.get(key) || { name: s.name, tier: s.tier, sources: [] };
        if (s.tier === g.tier && !g.sources.includes(s.source)) g.sources.push(s.source);
        bySkill.set(key, g);
      }
      const groups = [...bySkill.values()];
      const lines = groups.map(g =>
        `${g.name}: ${TIER_TEXT[g.tier]} (used in ${g.sources.slice(0, MAX_SOURCES).map(shortSource).join(', ')})`);

      const sources = topSourceOnly ? [groups[0].sources[0]] : groups.flatMap(g => g.sources.slice(0, MAX_SOURCES));
      const inSource = c => c.path.some(p => sources.includes(p));
      // A general question searches with the full skill name: "RAG" alone matches little text
      const named = topSourceOnly ? found[0].skill : groups.map(g => g.name).join(' ');
      const hits = await R.searchAsync(KB, question + ' ' + named, KB.chunks.length);
      const top = (hits.find(h => inSource(h.chunk)) || {}).chunk || KB.chunks.find(inSource);
      const head = (intro ? intro + '\n\n' : '') + lines.join('\n');
      // A general question's skill by its full name, for the on-device model's prompt
      const skill = topSourceOnly ? { skill: found[0].skill } : {};
      if (!top) return { text: head, lead: lines.join('\n'), ...skill };
      const body = chunkAnswer(top, question);
      return { text: head + '\n\n' + body, from: top.path.join(' › '), lead: lines.join('\n'), body, ...skill };
    }

    function fixed(question) {
      if (!KB) return null;
      // A job ad often mentions salary or a start date, so it skips the boundary check
      if (J && J.isJobAd(question)) return null;
      if (J && J.isLink(question)) return { text: J.LINK_REPLY };
      if (R.isBoundary(KB, question)) {
        return { text: `That's best discussed with me directly. Email me at ${EMAIL}.` };
      }
      const m = AskEngine.match(P, question);
      const resume = m.id === 'experience' && /\b(cv|resume|résumé)\b/i.test(question);
      if (m.kind === 'greeting' || (m.kind === 'answer' && (RULE_IDS.has(m.id) || resume))) {
        return { text: m.response };
      }
      return null;
    }

    async function answer(question) {
      if (!KB) return { text: AskEngine.findResponse(P, question) };
      const rule = fixed(question);
      if (rule) return rule;
      if (J && J.isJobAd(question)) return J.fit(question, { KB, R });
      const m = AskEngine.match(P, question);
      const found = skillQuestion(question);
      if (m.kind === 'answer' && CHIP_IDS.has(m.id) && !found.length) return { text: m.response };

      if (isGeneral(question)) {
        // "What is RAG?" names a skill I've used: say where, rather than refusing
        const named = R.skillLookup(KB, question);
        if (named.length) return skillAnswer(question, named, { intro: GENERAL_INTRO, topSourceOnly: true });
        const hits = await R.searchAsync(KB, question, 5);
        if (!R.confident(hits, KB, question)) {
          return { text: "That's a general question, and I only answer from what I've written about my work. Try asking where I've used it." };
        }
        const top = hits[0].chunk;
        const body = chunkAnswer(top, question);
        return { text: GENERAL_INTRO + '\n\n' + body, from: top.path.join(' › '), lead: '', body };
      }

      if (found.length) return skillAnswer(question, found);

      const hits = await R.searchAsync(KB, question, 5);
      if (R.confident(hits, KB, question)) {
        const top = hits[0].chunk;
        const body = chunkAnswer(top, question);
        return { text: body, from: top.path.join(' › '), lead: '', body };
      }
      return { text: "I haven't written about that yet. Send me the question and I'll reply by email.", sendable: question };
    }

    function kind(question) {
      if (KB && J && J.isJobAd(question)) return 'job';
      if (!KB || fixed(question)) return 'fixed';
      if (!isGeneral(question)) return 'about';
      return R.skillLookup(KB, question).length ? 'general-skill' : 'general';
    }

    answer.fixed = fixed;
    answer.kind = kind;
    answer.GENERAL_INTRO = GENERAL_INTRO;
    return answer;
  }

  const AIAnswer = { create, trimToSentences };
  if (typeof module !== 'undefined' && module.exports) module.exports = AIAnswer;
  else root.AIAnswer = AIAnswer;
})(typeof window !== 'undefined' ? window : this);
