# Self-hosted model weights (not in git)

assets/js/ai/config.js chooses where the on-device model downloads from. With
`MODEL_HOST = "pages"`, everything comes from this folder instead of Hugging Face and GitHub.
No weights are committed yet.

## Layout

For the default model, `Qwen2.5-1.5B-Instruct-q4f16_1-MLC`:

```
assets/models/Qwen2.5-1.5B-Instruct-q4f16_1-MLC/
  mlc-chat-config.json
  ndarray-cache.json
  tensor-cache.json
  tokenizer.json
  tokenizer_config.json
  params_shard_0.bin, params_shard_1.bin, …     (the weights; ndarray-cache.json lists them)
  Qwen2-1.5B-Instruct-q4f16_1_cs1k-webgpu.wasm     (the model library)
```

## Adding them

1. Download the repository files from https://huggingface.co/mlc-ai/Qwen2.5-1.5B-Instruct-q4f16_1-MLC
   (everything except README.md and .gitattributes) into the folder above.
2. Download the model library named in config.js (`MODEL_LIB_FILE`) from
   https://github.com/mlc-ai/binary-mlc-llm-libs/tree/main/web-llm-models/v0_2_87/base
   into the same folder.
3. Set `MODEL_HOST = "pages"` in assets/js/ai/config.js.
4. Test locally with `python3 -m http.server 3000`, turn on "Talk to AI Proteek" on ask.html,
   and check the network panel shows only this site.

The shards are under GitHub's 100 MB per-file limit, so they commit as ordinary files. Git LFS
would not help: GitHub Pages serves LFS pointer files, not their content.

## What it costs against GitHub Pages' limits

- Site size: Pages sites are limited to 1 GB. The site is about 38 MB today; adding this model
  (about 880 MB) brings it to about 920 MB, close to the limit and with no room for a second model.
- Bandwidth: Pages has a soft limit of 100 GB a month. Each first-time load of the model is
  about 880 MB, so roughly 110 first loads a month reach the limit. Return visits load from the
  browser's cache and cost nothing.
- Repository size: every committed version of the weights stays in git history. Replacing the
  model later adds another 880 MB to every clone unless history is rewritten.
