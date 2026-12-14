/* Ask Me: the on-device model (layer 2). Uses WebLLM (assets/vendor/web-llm/) in a Web Worker
   (assets/js/ai/worker.js). Which model, where it downloads from and whether it is offered at
   all is set in assets/js/ai/config.js.

   The model never answers a question about me on its own. answer.js (layer 1) always answers
   first, and the model's job depends on answer.kind(question):
     'about'          rewrite the layer 1 body in my voice. Skill tier lines, links and the
                      "From:" line are put back unchanged afterwards, never generated.
     'general'        answer from general knowledge in at most 3 sentences, with no passages.
     'general-skill'  answer in at most 2 sentences, then the layer 1 "where I've used it"
                      part is appended unchanged.
     'job'            turn the job-fit list into 3 to 5 sentences. Each skill's tier wording
                      must survive word for word, in the same sentence as the skill.
   Every reply is checked (see check below). If any check fails, the layer 1 answer is used.

   window.AIGenerate = {
     capable()        Promise of true only when WebGPU gives an adapter that can run the model
     load(onProgress) download and start the model. onProgress({ percent, mb, totalMb })
     ready            true once load() has finished
     reply(question, kind, l1, { onToken, kb })
                      Promise of { text, from?, model, problems, stats }. model is false when
                      the layer 1 answer is returned. onToken(textSoFar) streams the display text.
     lastStats        tokens per second of the last reply
   } */
(function () {
  const C = window.AIConfig;
  const LIB = new URL('assets/vendor/web-llm/web-llm.js', document.baseURI).href;
  const WORKER = new URL('assets/js/ai/worker.js', document.baseURI);

  // Every sentence of a rewrite must be at least this close (MiniLM cosine) to some sentence of
  // the layer 1 answer it rewrites
  const SENTENCE_MIN_COSINE = 0.55;

  const REWRITE = 'Rewrite the text below as Proteek, first person, friendly, under 100 words. ' +
    'Use only facts in the text. Do not add, remove or change any fact, number, name, tool or ' +
    'opinion. Never mention being an AI or a language model.';
  const GENERAL = n => `Answer the question from general knowledge in at most ${n} short, plain ` +
    'sentences. Say nothing about yourself or about Proteek. Never mention being an AI or a ' +
    'language model.';
  const JOB = 'Rewrite these facts about how my skills match a job ad as 3 to 5 friendly ' +
    'sentences, first person, as Proteek. Keep every skill name and its wording exactly as ' +
    'given, in the same sentence. Do not add, remove or change any fact, skill or level. Never ' +
    'mention being an AI or a language model.';
  const PERSONA = /language model|as an ai\b|i['’]m an ai\b|i am an ai\b|i don['’]t have personal/i;
  const LINK = /\[[^\]]+\]\([^)\s]+\)/g;
  const MAX_TOKENS = { about: 220, general: 160, 'general-skill': 120, job: 260 };

  let engine = null;
  let loading = null;

  async function capable() {
    try {
      if (!C.AI_ENABLED || !navigator.gpu) return false;
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return false;
      // q4f16 models compute in 16-bit floats, which not every GPU offers
      return !/f16/.test(C.MODEL_ID) || adapter.features.has('shader-f16');
    } catch (e) {
      return false;
    }
  }

  function load(onProgress = () => {}) {
    if (!loading) {
      loading = (async () => {
        const webllm = await import(LIB);
        const base = webllm.prebuiltAppConfig.model_list.find(m => m.model_id === C.MODEL_ID);
        if (!base) throw new Error(`${C.MODEL_ID} is not in WebLLM's prebuilt list`);
        const record = { ...base, model: C.model, model_lib: C.model_lib };
        const worker = new Worker(WORKER, { type: 'module' });
        engine = await webllm.CreateWebWorkerMLCEngine(worker, C.MODEL_ID, {
          appConfig: { model_list: [record] },
          initProgressCallback: r => {
            const mb = Number(((r.text || '').match(/(\d+)MB fetched/) || [])[1]) || null;
            onProgress({ percent: Math.round((r.progress || 0) * 100), mb, totalMb: C.DOWNLOAD_MB, text: r.text });
          },
        });
        AIGenerate.ready = true;
        return engine;
      })();
      // A failed load can be tried again
      loading.catch(() => { loading = null; });
    }
    return loading;
  }

  async function generate(system, user, maxTokens, onText) {
    const eng = await load();
    const stream = await eng.chat.completions.create({
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      stream: true,
      stream_options: { include_usage: true },
      temperature: 0.2,
      max_tokens: maxTokens,
    });
    let text = '', usage = null;
    for await (const chunk of stream) {
      const delta = chunk.choices[0] && chunk.choices[0].delta.content;
      if (delta) { text += delta; onText(text); }
      if (chunk.usage) usage = chunk.usage;
    }
    AIGenerate.lastStats = usage && usage.extra ? {
      decodeTokensPerSec: usage.extra.decode_tokens_per_s,
      prefillTokensPerSec: usage.extra.prefill_tokens_per_s,
      completionTokens: usage.completion_tokens,
    } : null;
    return text.trim();
  }

  // ---------- checks ----------

  // Words the model may use without a source
  const ALLOW = ['ai', 'ml', 'llm', 'llms', 'api', 'apis', 'ui', 'ux', 'pdf', 'pdfs', 'csv', 'json',
    'proteek', 'kumar', 'sanyal'];
  // Well-known companies and tools, so a sentence-initial "Google" is still caught
  const KNOWN = ['google', 'microsoft', 'amazon', 'aws', 'azure', 'meta', 'facebook', 'apple', 'openai',
    'anthropic', 'ibm', 'oracle', 'sap', 'salesforce', 'tableau', 'snowflake', 'databricks', 'nvidia',
    'intel', 'deloitte', 'accenture', 'infosys', 'tcs', 'wipro', 'kpmg', 'pwc', 'github', 'gitlab',
    'docker', 'kubernetes', 'apache spark', 'hadoop', 'kafka', 'airflow', 'java', 'javascript',
    'typescript', 'python', 'sql', 'microsoft excel', 'jira', 'confluence', 'sharepoint', 'power bi',
    'looker', 'qlik', 'sas', 'spss', 'matlab', 'tensorflow', 'pytorch', 'keras', 'scikit-learn',
    'pandas', 'numpy', 'langchain', 'llamaindex', 'faiss', 'pinecone', 'chatgpt', 'gpt', 'claude',
    'gemini', 'llama', 'mistral', 'bert', 'hugging face', 'sagemaker', 'bedrock', 'bigquery',
    'redshift', 'postgres', 'postgresql', 'mysql', 'mongodb', 'flask', 'django', 'fastapi', 'streamlit'];
  // Shapes that mark a product or company: PyTorch, EC2, GPT-4, "Acme Pty Ltd"
  const NAME_SHAPES = [
    /\b[A-Za-z]+[a-z][A-Z][A-Za-z]*\b/g,
    /\b[A-Z][A-Za-z]*\d[\w.-]*\b/g,
    /\b[A-Z]{2,}\b/g,
    /\b(?:[A-Z][\w&]*\s)+(?:Inc|Ltd|Pty|Corp|Corporation|Technologies|Solutions|Systems|Labs|Group|Bank|University)\b/g,
  ];

  // Tools from the KB's skill names and employers from its work-project titles
  let kbTerms = null, kbFor = null;
  function knowledgeTerms(kb) {
    if (kbFor === kb) return kbTerms;
    const out = new Set();
    for (const s of (kb && kb.skills) || []) {
      for (const part of s.skill.replace(/[()]/g, ',').split(/,|\band\b/)) {
        const t = part.trim();
        // Names only: every word capitalised, or an acronym ("Power BI", "XGBoost", "SQL")
        if (t.length > 1 && t.split(/\s+/).every(w => /^[A-Z0-9#]/.test(w))) out.add(t.toLowerCase());
      }
    }
    for (const c of (kb && kb.chunks) || []) {
      if (c.path[0] !== 'Work projects' || !c.path[1]) continue;
      const parts = c.path[1].split(' · ').filter(p => !/\d/.test(p) && !/(analyst|engineer|intern|developer|scientist)$/i.test(p));
      if (parts.length) out.add(parts[parts.length - 1].toLowerCase());
    }
    kbFor = kb;
    kbTerms = [...out];
    return kbTerms;
  }

  const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const has = (text, term) => new RegExp(`(^|[^a-z0-9])${escape(term)}($|[^a-z0-9])`).test(text);

  // Numbers and names in the text that the sources don't contain
  function unsupported(text, sources, kb) {
    const src = sources.toLowerCase();
    const low = text.toLowerCase();
    const flagged = new Set();
    for (const n of text.match(/\d+(?:[.,]\d+)*/g) || []) if (!src.includes(n)) flagged.add(n);
    for (const t of new Set([...KNOWN, ...knowledgeTerms(kb)])) if (has(low, t) && !has(src, t)) flagged.add(t);
    for (const re of NAME_SHAPES) {
      for (const m of text.match(re) || []) {
        const t = m.toLowerCase();
        if (!ALLOW.includes(t) && !has(src, t)) flagged.add(m);
      }
    }
    return [...flagged];
  }

  const sentences = text => text.split(/(?<=[.!?])\s+|\n+/).map(s => s.replace(/^[-*•]\s+/, '').trim())
    .filter(s => /[a-z]/i.test(s));

  // Rewrite sentences whose best MiniLM cosine to the original falls under SENTENCE_MIN_COSINE.
  // Without the embedding model nothing can be checked, so the rewrite fails.
  async function drifted(rewrite, original) {
    const E = window.AIEmbed;
    if (!E || !E.ready) return ['(embedding model not ready)'];
    const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
    const ref = [];
    for (const s of sentences(original)) ref.push(await E.embed(s));
    const out = [];
    for (const s of sentences(rewrite)) {
      const v = await E.embed(s);
      const best = Math.max(...ref.map(r => dot(v, r)));
      if (best < SENTENCE_MIN_COSINE) out.push(`${s} (${best.toFixed(2)})`);
    }
    return out;
  }

  // ---------- replies ----------

  async function reply(question, kind, l1, { onToken = () => {}, kb = null } = {}) {
    const fallback = problems => {
      if (problems.length) console.warn('In-browser AI answer replaced with my notes:', problems, { question, kind });
      return { ...l1, model: false, problems, stats: AIGenerate.lastStats || null };
    };
    AIGenerate.lastStats = null;

    if (kind === 'job') {
      if (!l1.facts || !l1.facts.length) return fallback([]);
      const phrase = f => (f.closest ? `Not yet, but I've done something close: ${f.closest}` : f.wording);
      const facts = l1.facts.map(f => `${f.name}: ${phrase(f)}`).concat(l1.pickUp ? [l1.pickUp] : []).join('\n');
      const wrap = t => [t, l1.cv].filter(Boolean).join('\n\n');
      const text = await generate(JOB, facts, MAX_TOKENS.job, t => onToken(wrap(t)));
      const said = sentences(text);
      const problems = [];
      if (!text) problems.push('empty');
      if (PERSONA.test(text)) problems.push('mentions being an AI');
      if (said.length < 3 || said.length > 5) problems.push(`${said.length} sentences, not 3 to 5`);
      for (const f of l1.facts) {
        const want = (f.closest ? f.closest : f.wording).toLowerCase();
        const kept = said.some(s => s.toLowerCase().includes(f.name.toLowerCase()) && s.toLowerCase().includes(want));
        if (!kept) problems.push(`tier changed or missing: ${f.name}`);
      }
      problems.push(...unsupported(text, `${l1.text}\n${facts}`, kb).map(t => `not in the facts: ${t}`));
      return problems.length ? fallback(problems) : { ...l1, text: wrap(text), model: true, problems, stats: AIGenerate.lastStats };
    }

    if (kind === 'about') {
      // Only answers built from my notes get rewritten; refusals and hand-written answers stand
      if (!l1.body) return fallback([]);
      const links = l1.body.match(LINK) || [];
      const plain = l1.body.replace(LINK, '').replace(/\s*·\s*(?=\s|$)/g, '').replace(/[ \t]+\n/g, '\n').trim();
      const wrap = t => [l1.lead, t, links.join(' · ')].filter(Boolean).join('\n\n');
      const text = await generate(REWRITE, plain, MAX_TOKENS.about, t => onToken(wrap(t)));
      const problems = [];
      if (!text) problems.push('empty');
      if (PERSONA.test(text)) problems.push('mentions being an AI');
      problems.push(...unsupported(text, `${l1.text}\n${question}`, kb).map(t => `not in my notes: ${t}`));
      if (!problems.length) problems.push(...(await drifted(text, plain)).map(s => `drifted: ${s}`));
      return problems.length ? fallback(problems) : { ...l1, text: wrap(text), model: true, problems, stats: AIGenerate.lastStats };
    }

    const n = kind === 'general' ? 3 : 2;
    // "I haven't written a general explainer, but here's where I've used it:" becomes
    // "Here's where I've used it:" once the model has given the general answer
    const usedIt = kind === 'general-skill' && l1.body
      ? `Here's where I've used it:\n\n${[l1.lead, l1.body].filter(Boolean).join('\n\n')}` : '';
    const wrap = t => [t, usedIt].filter(Boolean).join('\n\n');
    // "What is RAG?" alone is ambiguous to a small model; the skill's full name in my notes isn't
    const topic = kind === 'general-skill' && l1.skill ? l1.skill : '';
    const prompt = topic ? `${question}\n\n(Here it means: ${topic}.)` : question;
    const text = await generate(GENERAL(n), prompt, MAX_TOKENS[kind], t => onToken(wrap(t)));
    const problems = [];
    if (!text) problems.push('empty');
    if (PERSONA.test(text)) problems.push('mentions being an AI');
    if (/\bproteek\b/i.test(text)) problems.push('mentions Proteek');
    if (sentences(text).length > n) problems.push(`more than ${n} sentences`);
    problems.push(...unsupported(text, prompt, kb).map(t => `not in the question: ${t}`));
    if (problems.length) return fallback(problems);
    return kind === 'general'
      ? { text, model: true, problems, stats: AIGenerate.lastStats }
      : { ...l1, text: wrap(text), model: true, problems, stats: AIGenerate.lastStats };
  }

  const AIGenerate = { ready: false, capable, load, reply, lastStats: null, SENTENCE_MIN_COSINE };
  window.AIGenerate = AIGenerate;
})();
