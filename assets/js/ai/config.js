/* Ask Me: which model the on-device AI uses and where it downloads from.
   Read by assets/js/ai/generate.js. The only file to edit when changing either.

   AI_ENABLED
     false (default): the "Try the in-browser AI" switch never shows and nothing below is used.
     true: the switch shows on browsers that can run the model (WebGPU with 16-bit floats).

   MODEL_HOST
     "huggingface"  WebLLM's default prebuilt URLs. The weights come from Hugging Face's public
                    file host (huggingface.co) and the model library from GitHub's raw file host
                    (raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs). Nothing of mine runs
                    on either.
     "pages"        Everything from this site, under assets/models/<MODEL_ID>/. The weights are
                    not in git; assets/models/README.md says how to add them and what that costs
                    against GitHub Pages' limits.

   MODEL_LIB_FILE and MODEL_LIB_VERSION must match MODEL_ID; the pair for each model is in
   WebLLM's prebuiltAppConfig (assets/vendor/web-llm/web-llm.js, search for the model id).
   DOWNLOAD_MB is what a first visit downloads: weights plus model library, from the model's
   ndarray-cache.json. It is shown next to the switch. */
window.AIConfig = (function () {
  const AI_ENABLED = false;
  const MODEL_ID = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';
  const MODEL_HOST = 'huggingface';
  const MODEL_LIB_FILE = 'Qwen2-1.5B-Instruct-q4f16_1_cs1k-webgpu.wasm';
  const MODEL_LIB_VERSION = 'v0_2_87/base';
  const DOWNLOAD_MB = 880;

  const hosts = {
    huggingface: {
      model: `https://huggingface.co/mlc-ai/${MODEL_ID}`,
      model_lib: `https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/${MODEL_LIB_VERSION}/${MODEL_LIB_FILE}`,
    },
    pages: {
      // WebLLM appends "resolve/main/" to a model URL that doesn't contain "/resolve/".
      // "resolve/../" satisfies that check and then normalises away, so the files can sit
      // directly in assets/models/<MODEL_ID>/.
      model: new URL(`assets/models/${MODEL_ID}/resolve/../`, document.baseURI).href,
      model_lib: new URL(`assets/models/${MODEL_ID}/${MODEL_LIB_FILE}`, document.baseURI).href,
    },
  };

  return { AI_ENABLED, MODEL_ID, MODEL_HOST, DOWNLOAD_MB, ...hosts[MODEL_HOST] };
})();
