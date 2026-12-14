// Embeds knowledge base chunks with the vendored all-MiniLM-L6-v2 model.
// Run through tools/build_kb.py --embed, which sends on stdin:
//   {out, model, chunks: [{id, hash, input}]}
// and gets assets/ai/kb-embeddings.json back:
//   {model, dtype, dims, pooling, normalize, vectors: {id: {hash, vector}}}
// Vectors whose hash is unchanged are reused from the existing file.
//
// It loads the same browser build of Transformers.js and the same WASM runtime
// the Ask Me page uses, so chunk and query vectors come from identical code.
// Nothing is fetched from the network. Node 18 or later, no npm packages.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = pathToFileURL(path.join(ROOT, 'assets/vendor')).href + '/';
export const MODEL = 'all-MiniLM-L6-v2';
export const DTYPE = 'q8';

// The bundle reads models with fetch. Serve file:// URLs under assets/vendor from disk and refuse everything else.
async function localFetch(input) {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith(VENDOR)) throw new Error('blocked fetch outside assets/vendor: ' + url);
  try {
    return new Response(await readFile(fileURLToPath(url)), { status: 200 });
  } catch {
    return new Response(null, { status: 404 });
  }
}

// Returns embed(texts) -> Promise of unit-length vectors, one per text.
export async function loadModel() {
  globalThis.fetch = localFetch;
  // In Node the bundle asks for onnxruntime-node, which it doesn't include. Hiding the Node
  // marker while it loads makes it use the bundled WASM runtime, as it does in the browser.
  const release = Object.getOwnPropertyDescriptor(process, 'release');
  Object.defineProperty(process, 'release', { value: { name: 'browser-build' }, configurable: true });
  let T;
  try {
    T = await import(VENDOR + 'transformers/transformers.min.js');
  } finally {
    Object.defineProperty(process, 'release', release);
  }
  T.env.allowRemoteModels = false;
  T.env.allowLocalModels = true;
  T.env.localModelPath = VENDOR + 'models/';
  T.env.useBrowserCache = false;
  T.env.useWasmCache = false;
  T.env.backends.onnx.wasm.wasmPaths = {
    mjs: VENDOR + 'transformers/ort-wasm-simd-threaded.mjs',
    wasm: VENDOR + 'transformers/ort-wasm-simd-threaded.wasm',
  };
  T.env.backends.onnx.wasm.numThreads = 1;
  const extractor = await T.pipeline('feature-extraction', MODEL, { dtype: DTYPE, device: 'wasm' });
  return async texts => (await extractor(texts, { pooling: 'mean', normalize: true })).tolist();
}

const round = v => v.map(x => Math.round(x * 1e4) / 1e4);

async function main() {
  let input = '';
  for await (const part of process.stdin) input += part;
  const { out, model, chunks } = JSON.parse(input);
  if (model !== MODEL) throw new Error(`build_kb.py asked for ${model}, this script embeds with ${MODEL}`);

  let old = {};
  try {
    const prev = JSON.parse(await readFile(out, 'utf8'));
    if (prev.model === MODEL && prev.dtype === DTYPE) old = prev.vectors || {};
  } catch { /* no previous file */ }

  const vectors = {};
  const todo = [];
  for (const c of chunks) {
    if (old[c.id] && old[c.id].hash === c.hash) vectors[c.id] = old[c.id];
    else todo.push(c);
  }
  if (todo.length) {
    // One at a time, like the browser's query. The q8 model scales activations across a batch,
    // so batching would make a chunk's vector depend on which chunks share its batch.
    const embed = await loadModel();
    for (const c of todo) vectors[c.id] = { hash: c.hash, vector: round((await embed([c.input]))[0]) };
  }

  // One chunk per line keeps diffs readable; ids follow the index order
  const dims = chunks.length ? vectors[chunks[0].id].vector.length : 0;
  const head = { model: MODEL, dtype: DTYPE, dims, pooling: 'mean', normalize: true };
  const lines = chunks.map(c => `    ${JSON.stringify(c.id)}: ${JSON.stringify(vectors[c.id])}`);
  const text = JSON.stringify(head, null, 2).replace(/\n}$/, ',\n  "vectors": {\n' + lines.join(',\n') + '\n  }\n}\n');
  let same = false;
  try { same = (await readFile(out, 'utf8')) === text; } catch { /* new file */ }
  if (!same) await writeFile(out, text);
  const rel = path.relative(ROOT, out);
  console.log(same ? `${rel}: no changes.` : `Updated: ${rel} (${chunks.length} vectors, ${todo.length} embedded, ${chunks.length - todo.length} reused)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message || e); process.exit(1); });
}
