# Vendored files

Third-party files served from this site, so the Ask Me page never fetches from another host.
Only assets/js/ai/embed.js (in the browser) and tools/embed_chunks.mjs (at build time) load them.

| Path | Package | Version | Source | Licence |
|---|---|---|---|---|
| transformers/transformers.min.js | @huggingface/transformers (browser build, includes onnxruntime-web's JavaScript) | 4.3.2 | https://www.npmjs.com/package/@huggingface/transformers/v/4.3.2 (dist/transformers.min.js) | Apache-2.0, see transformers/LICENSE |
| transformers/ort-wasm-simd-threaded.wasm, transformers/ort-wasm-simd-threaded.mjs | onnxruntime-web (the WASM runtime pinned by Transformers.js 4.3.2) | 1.31.0-dev.20260914-8d85527a0 | https://www.npmjs.com/package/onnxruntime-web/v/1.31.0-dev.20260914-8d85527a0 (dist/) | MIT, https://github.com/microsoft/onnxruntime/blob/main/LICENSE |
| models/all-MiniLM-L6-v2/ | Xenova/all-MiniLM-L6-v2: config.json, tokenizer.json, tokenizer_config.json, special_tokens_map.json, onnx/model_quantized.onnx (q8) | commit 751bff37182d3f1213fa05d7196b954e230abad9 | https://huggingface.co/Xenova/all-MiniLM-L6-v2 (ONNX conversion of https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) | Apache-2.0 |

| web-llm/web-llm.js | @mlc-ai/web-llm (ES module build, lib/index.js, renamed; source-map comment removed) | 0.2.89 | https://www.npmjs.com/package/@mlc-ai/web-llm/v/0.2.89 | Apache-2.0, see web-llm/LICENSE |

web-llm/web-llm.js is loaded by assets/js/ai/generate.js and assets/js/ai/worker.js, only after
a visitor turns on "Talk to AI Proteek". The model it runs is not vendored: see
assets/js/ai/config.js and assets/models/README.md. The default model,
Llama-3.2-1B-Instruct-q4f16_1-MLC, is under Meta's Llama 3.2 Community License
(https://huggingface.co/meta-llama/Llama-3.2-1B-Instruct/blob/main/LICENSE.txt).

transformers/LICENSE is the licence file from the @huggingface/transformers package.
onnxruntime-web doesn't ship a licence file in its npm package, so its licence is linked above.

## Notes

- The plain WASM build (14 MB) is used instead of the .asyncify build (27 MB) that
  Transformers.js picks by default. The plain build is the one it uses on Safari before 26,
  and it runs this model on one thread without problems.
- To update: install the new @huggingface/transformers outside the repo, copy the files above,
  update the versions in this table, then run `python3 tools/build_kb.py --embed` and
  `node .claude/ai-test.js --compare`.
- SHA-256 of onnx/model_quantized.onnx:
  afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1
