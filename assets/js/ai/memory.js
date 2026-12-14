/* Ask Me: remembers a visitor between visits, in their own browser's localStorage and nowhere
   else. Nothing here is sent anywhere. Every storage call is wrapped, and when storage is
   unavailable (private mode, blocked cookies) the page works as before and remembers nothing.
   Works in the browser (window.AIMemory) and in Node (module.exports, parsing only).

   Stored under KEY:
     { v, visitor: { role, company }, hiringFor, jobAd: { title, text }, turns: [{ q, a, from }], updated }
   visitor     what they said about themselves ("I'm a recruiter at Acme")
   hiringFor   the role they said they're hiring for ("we're hiring for a data analyst")
   jobAd       the last job ad they pasted, and its title when one can be read from it
   turns       the last MAX_TURNS questions and answers

   AIMemory.available         true when localStorage can be read and written
   AIMemory.load()            the stored state, or null
   AIMemory.record(q, reply, kind)   add a turn, and any intro or job ad in q. kind is answer.kind(q)
   AIMemory.forget()          clear everything and stop remembering until the page is reloaded
   AIMemory.introFrom(text)   { role?, company?, hiringFor? } or null
   AIMemory.adTitle(text)     "Machine Learning Engineer" from an ad's first line, or null
   AIMemory.lastRole(state)   the role to greet a returning visitor with, or null */
(function (root) {
  const KEY = 'ask-memory';
  const VERSION = 1;
  const MAX_TURNS = 10;
  const MAX_TEXT = 1500;
  const MAX_AD = 6000;

  // Last words of a job title or of a visitor's own role
  const ROLE_WORDS = 'recruiter|recruitment|talent|sourcer|manager|founder|cofounder|co-founder|director|' +
    'head|lead|owner|partner|consultant|engineer|analyst|scientist|developer|architect|designer|' +
    'specialist|officer|administrator|coordinator|associate|intern|cto|ceo|cio|hr|executive|advisor|adviser';
  const ROLE = new RegExp(`^(?:[a-z][a-z-]*\\s+){0,3}(?:${ROLE_WORDS})$`, 'i');
  const APOS = /[’`]/g;

  // Where a captured name stops: punctuation, or a word that starts a new clause
  const stopAt = s => s.split(/[,.;:!?()]|\s(?:and|but|who|which|where|so|we|i|looking|hiring|in|to|based)\s/i)[0].trim();
  const words = (s, n) => s.split(/\s+/).slice(0, n).join(' ');

  function company(raw) {
    const c = words(stopAt(raw), 5).replace(/\s+(?:team|now)$/i, '');
    return /^[A-Z0-9]/.test(c) ? c : null;
  }

  function introFrom(text) {
    const t = String(text).replace(APOS, "'");
    const out = {};
    // "I'm a recruiter at Acme", "I am the hiring manager for Acme", "I'm a recruiter"
    const self = t.match(/\bI(?:'m| am)\s+(?:a|an|the)\s+([a-z][a-z -]{1,40}?)(?:\s+(?:at|with|from|for)\s+([^\n]+?))?(?=[,.;:!?\n]|$|\s+(?:and|but|who|looking|hiring)\b)/i);
    if (self && ROLE.test(self[1].trim())) {
      out.role = self[1].trim().toLowerCase();
      if (self[2] && company(self[2])) out.company = company(self[2]);
    }
    // "I work at Acme", "I'm from Acme", "I recruit for Acme"
    const at = !out.company && t.match(/\bI(?:'m| am)?\s*(?:work|recruit|hire)\s+(?:at|for|with)\s+([^\n]+)|\bI(?:'m| am)\s+(?:from|with)\s+([^\n]+)/i);
    if (at && company(at[1] || at[2])) out.company = company(at[1] || at[2]);
    // "We're hiring for a data analyst", "we are looking for an ML engineer"
    const hiring = t.match(/\b(?:we(?:'re| are)|I(?:'m| am))\s+(?:currently\s+|now\s+)?(?:hiring|recruiting|looking)\s+(?:for\s+)?(?:an?\s+)?([^\n]+)/i);
    if (hiring) {
      const role = words(stopAt(hiring[1]), 5).replace(/\s+(?:role|position|job)$/i, '').trim();
      if (ROLE.test(role)) out.hiringFor = role;
    }
    return Object.keys(out).length ? out : null;
  }

  // "Data Analyst, Customer Insights (Brisbane, hybrid)" -> "Data Analyst"
  function adTitle(text) {
    const first = String(text).split('\n').map(l => l.trim()).find(Boolean) || '';
    const title = first.replace(/^(?:job title|title|role|position)\s*:\s*/i, '')
      .split(/\s+[(|–—-]\s*|[(,|]/)[0].trim();
    if (title.length <= 50 && ROLE.test(title)) return title;
    const looking = String(text).match(/\blooking for an?\s+([A-Z][\w ]{2,50}?)\s+to\b/);
    return looking && ROLE.test(looking[1]) ? looking[1] : null;
  }

  const lastRole = state => (state && ((state.jobAd && state.jobAd.title) || state.hiringFor)) || null;

  // ---------- storage ----------

  const store = (() => {
    try {
      const s = root.localStorage;
      const probe = KEY + '-probe';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return s;
    } catch (e) {
      return null;
    }
  })();
  let paused = false;

  function load() {
    if (!store) return null;
    try {
      const state = JSON.parse(store.getItem(KEY));
      return state && state.v === VERSION ? state : null;
    } catch (e) {
      return null;
    }
  }

  function save(state) {
    if (!store || paused) return;
    try {
      store.setItem(KEY, JSON.stringify({ ...state, v: VERSION, updated: new Date().toISOString() }));
    } catch (e) {
      // Full or blocked: this visit just isn't remembered
    }
  }

  const cap = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  function record(question, reply, kind) {
    if (!store || paused) return;
    const state = load() || { visitor: {}, hiringFor: null, jobAd: null, turns: [] };
    const intro = kind === 'job' ? null : introFrom(question);
    if (intro) {
      if (intro.role) state.visitor.role = intro.role;
      if (intro.company) state.visitor.company = intro.company;
      if (intro.hiringFor) state.hiringFor = intro.hiringFor;
    }
    if (kind === 'job') state.jobAd = { title: adTitle(question), text: cap(question, MAX_AD) };
    const turn = { q: cap(question, MAX_TEXT), a: cap(reply.text || '', MAX_TEXT) };
    if (reply.from) turn.from = reply.from;
    state.turns = [...(state.turns || []), turn].slice(-MAX_TURNS);
    save(state);
  }

  function forget() {
    paused = true;
    if (!store) return;
    try {
      store.removeItem(KEY);
    } catch (e) {
      // Nothing more can be done from here
    }
  }

  const AIMemory = { available: !!store, load, record, forget, introFrom, adTitle, lastRole, KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = AIMemory;
  else root.AIMemory = AIMemory;
})(typeof window !== 'undefined' ? window : this);
