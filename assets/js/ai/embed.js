/* Ask Me embeddings. Loads the vendored all-MiniLM-L6-v2 model so retrieve.js can match
   paraphrased questions, not only shared words. Everything comes from this site:
   assets/vendor/transformers/ (Transformers.js and its WASM runtime) and
   assets/vendor/models/ (the model). Chunk vectors are built ahead of time by
   tools/build_kb.py --embed, so the browser only embeds the question.

   window.AIEmbed = {
     ready            true once the model and chunk vectors are loaded
     load(kb)         start loading; kb is the parsed kb-index.json. Safe to call twice.
     embed(text)      Promise of a unit-length vector for the question
     vector(chunkId)  the stored vector for a chunk, or null
   }
   If anything fails, ready stays false and retrieve.js keeps using BM25 alone. */
(function () {
  const BASE = new URL('assets/', document.baseURI).href;
  const VENDOR = BASE + 'vendor/';
  const MODEL = 'all-MiniLM-L6-v2';

  let loading = null, extractor = null, vectors = null;

  const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

  // Every chunk needs a vector built from its current text, or the blend would favour the
  // chunks that have one. Any gap and the whole set is dropped.
  function matchVectors(kb, data) {
    if (data.model !== MODEL) return null;
    const out = new Map();
    for (const c of kb.chunks) {
      const v = data.vectors[c.id];
      if (!v || v.hash !== c.hash || v.vector.length !== data.dims) return null;
      out.set(c.id, v.vector);
    }
    return out;
  }

  async function start(kb) {
    const [T, data] = await Promise.all([
      import(VENDOR + 'transformers/transformers.min.js'),
      getJSON(BASE + 'ai/kb-embeddings.json'),
    ]);
    const matched = matchVectors(kb, data);
    if (!matched) throw new Error('kb-embeddings.json does not match kb-index.json');

    T.env.allowRemoteModels = false;
    T.env.allowLocalModels = true;
    // A path, not a full URL: Transformers.js skips its local "does this file exist" check
    // for http(s) URLs, and then never loads the tokenizer
    T.env.localModelPath = new URL(VENDOR + 'models/').pathname;
    T.env.backends.onnx.wasm.wasmPaths = {
      mjs: VENDOR + 'transformers/ort-wasm-simd-threaded.mjs',
      wasm: VENDOR + 'transformers/ort-wasm-simd-threaded.wasm',
    };
    // GitHub Pages doesn't send the headers threads need, and one thread is plenty for this model
    T.env.backends.onnx.wasm.numThreads = 1;
    extractor = await T.pipeline('feature-extraction', MODEL, { dtype: 'q8', device: 'wasm' });
    vectors = matched;
    AIEmbed.ready = true;
  }

  const AIEmbed = {
    ready: false,
    load(kb) {
      if (!loading) {
        loading = (kb && kb.chunks ? Promise.resolve(kb) : getJSON(BASE + 'ai/kb-index.json'))
          .then(start)
          .catch(() => { extractor = vectors = null; AIEmbed.ready = false; });
      }
      return loading;
    },
    async embed(text) {
      if (!extractor) throw new Error('AIEmbed is not ready');
      return (await extractor(String(text), { pooling: 'mean', normalize: true })).tolist()[0];
    },
    vector(id) {
      return (vectors && vectors.get(id)) || null;
    },
  };

  window.AIEmbed = AIEmbed;
})();
