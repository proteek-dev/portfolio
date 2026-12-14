/* Ask Me: job ads. A recruiter pastes an ad and gets my tier for each skill it asks for,
   straight from the knowledge base index. Works in the browser (window.AIJobs) and in Node
   (module.exports).

   AIJobs.isJobAd(text)          true for a long message that reads like a job ad
   AIJobs.isLink(text)           true for a message with a web link (I can't open those)
   AIJobs.fit(text, { KB, R })   { text, facts, pickUp, cv } where facts is
                                 [{ name, tier, wording } or { name, closest }]. Tiers are the
                                 ones in the index, never raised. */
(function (root) {
  const MIN_LENGTH = 400;
  const MIN_SIGNALS = 2;
  const SIGNALS = [/\bresponsibilit(y|ies)\b/i, /\brequirements?\b/i, /\bexperience\b/i, /\brole\b/i,
    /\bskills?\b/i, /\bqualifications?\b/i, /\byou will\b/i, /\babout you\b/i];
  const LINK = /\bhttps?:\/\/\S+|\bwww\.\S+\.\S+/i;
  const MAX_ITEMS = 12;
  const RESUME = 'assets/Proteek_Sanyal_Resume.pdf';
  const PICK_UP_TITLE = 'How I pick up a new tool';
  const WORDING = {
    strong: "I'm strong in this",
    worked: "I've worked with this",
    briefly: "I've worked with it briefly",
  };
  const TIER_RANK = { strong: 3, worked: 2, briefly: 1 };
  const LINK_REPLY = "I can't open links from here. Paste the text of the ad and I'll tell you where I fit.";

  // Tools an ad may ask for, in families. When one isn't in my index, the closest skill I do
  // have is the highest-tier member of the same family that is.
  const FAMILIES = [
    ['power bi', 'tableau', 'looker', 'qlik', 'metabase', 'superset'],
    ['aws', 'azure', 'gcp', 'google cloud'],
    ['sql', 'snowflake', 'bigquery', 'redshift', 'synapse', 'postgresql', 'mysql', 'oracle'],
    ['azure data factory', 'databricks', 'airflow', 'dbt', 'spark', 'pyspark', 'etl'],
    ['pytorch', 'scikit-learn', 'xgboost', 'tensorflow', 'keras', 'jax', 'lightgbm'],
    ['python', 'r', 'scala', 'java', 'julia', 'sas', 'matlab'],
    ['docker', 'kubernetes', 'container orchestration'],
    ['aws sagemaker', 'mlflow', 'kubeflow', 'weights & biases', 'vertex ai', 'mlops'],
    ['langchain', 'faiss', 'llamaindex', 'pinecone', 'vector database'],
    ['power query', 'excel', 'google sheets'],
    ['scrum', 'agile', 'git', 'jira'],
  ];

  // An ad's tool that my index matches only through a narrower skill. "TensorFlow" is a
  // TensorFlow or Keras skill when the index has one, and only otherwise TensorFlow Lite.
  const BROADER = [{ tool: 'tensorflow', narrower: ['tensorflow lite', 'tflite'], skills: ['TensorFlow', 'Keras'] }];

  const isLink = text => LINK.test(String(text)) && !isJobAd(text);

  function isJobAd(text) {
    text = String(text);
    return text.length > MIN_LENGTH && SIGNALS.filter(r => r.test(text)).length >= MIN_SIGNALS;
  }

  // Bullet lines, and the sentences of other lines
  function units(text) {
    const out = [];
    for (const raw of String(text).split(/\n+/)) {
      const line = raw.trim();
      if (!line) continue;
      if (/^([-*•·▪]|\d+[.)])\s*/.test(line)) out.push(line.replace(/^([-*•·▪]|\d+[.)])\s*/, ''));
      else out.push(...line.split(/(?<=[.!?])\s+/));
    }
    return out;
  }

  const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "R" only as a capital standing alone, so "r" in other words never counts
  const findTool = (line, tool) => {
    const re = tool === 'r' ? /(^|[^\w])R([^\w+#]|$)/ : new RegExp(`(^|[^a-z0-9])${escape(tool)}($|[^a-z0-9])`, 'i');
    const m = line.match(re);
    return m ? line.substr(m.index + m[1].length, tool.length) : null;
  };

  // My best tier for a skill named in text, or null when the index doesn't have it
  function best(KB, R, text) {
    const found = R.skillLookup(KB, text);
    return found.length ? found.sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier])[0] : null;
  }

  // Swap the narrower skill for the broader one when the line names the broad tool and the
  // index has it
  function preferBroader(KB, R, unit, found) {
    for (const b of BROADER) {
      if (!findTool(unit, b.tool) || b.narrower.some(n => findTool(unit, n))) continue;
      // One per index entry: "TensorFlow, Keras" gives TensorFlow, not both
      const broad = b.skills.flatMap(n => R.skillLookup(KB, n))
        .filter(s => b.skills.some(n => n.toLowerCase() === s.name.toLowerCase()))
        .filter((s, i, all) => all.findIndex(o => o.skill === s.skill && o.source === s.source) === i);
      if (broad.length) found = found.filter(s => !b.narrower.includes(s.name.toLowerCase())).concat(broad);
    }
    return found;
  }

  function pickUpSentence(KB) {
    const chunk = KB.chunks.find(c => c.title === PICK_UP_TITLE);
    if (!chunk) return '';
    const sentences = chunk.text.split(/(?<=[.!?])\s+/);
    // The general claim ("I can learn most things within two weeks"), not an example of it
    return sentences.find(s => /\bI can learn\b/.test(s))
      || sentences.find(s => /\bweeks?\b/.test(s) && !/^(It|This|That)\b/.test(s)) || sentences[0];
  }

  function fit(text, { KB, R }) {
    const facts = [];
    const seen = new Set();
    const add = f => {
      const key = f.name.toLowerCase();
      if (seen.has(key) || facts.length >= MAX_ITEMS) return;
      seen.add(key);
      facts.push(f);
    };
    for (const unit of units(text)) {
      // Skills in my index, at my highest tier for each
      const found = preferBroader(KB, R, unit, R.skillLookup(KB, unit));
      const byName = new Map();
      for (const s of found) {
        const k = s.name.toLowerCase();
        if (!byName.has(k) || TIER_RANK[s.tier] > TIER_RANK[byName.get(k).tier]) byName.set(k, s);
      }
      // "AWS" and "AWS SageMaker" from the same line: keep the more specific one
      const names = [...byName.keys()];
      for (const [k, s] of byName) {
        if (names.some(n => n !== k && n.startsWith(k + ' '))) continue;
        add({ name: s.name, tier: s.tier, wording: WORDING[s.tier] });
      }
      // Tools the ad names that my index doesn't have
      for (const family of FAMILIES) {
        for (const tool of family) {
          const written = findTool(unit, tool);
          if (!written || best(KB, R, tool)) continue;
          const close = family.map(t => best(KB, R, t)).filter(Boolean)
            .sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier])[0];
          if (close) add({ name: written, closest: `${close.name} (${WORDING[close.tier]})` });
        }
      }
    }

    const cv = `[Want my CV?](${RESUME})`;
    if (!facts.length) {
      return {
        text: `I couldn't pick out specific skills in this ad, so I can't say how I fit yet. Ask me about any skill it lists.\n\n${cv}`,
        facts, pickUp: '', cv,
      };
    }
    const lines = facts.map(f => (f.closest
      ? `- ${f.name}: Not yet, but I've done something close: ${f.closest}`
      : `- ${f.name}: ${f.wording}`));
    const pickUp = facts.some(f => f.closest) ? pickUpSentence(KB) : '';
    const parts = ["Here's how I match what this ad asks for:", lines.join('\n')];
    if (pickUp) parts.push(`For the ones I haven't used: ${pickUp.charAt(0).toLowerCase()}${pickUp.slice(1)}`);
    parts.push(cv);
    return { text: parts.join('\n\n'), facts, pickUp, cv };
  }

  const AIJobs = { isJobAd, isLink, fit, LINK_REPLY, WORDING };
  if (typeof module !== 'undefined' && module.exports) module.exports = AIJobs;
  else root.AIJobs = AIJobs;
})(typeof window !== 'undefined' ? window : this);
