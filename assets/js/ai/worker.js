/* Runs the WebLLM engine off the main thread, so the page never freezes while the model loads
   or writes. Started by assets/js/ai/generate.js as a module worker. */
import { WebWorkerMLCEngineHandler } from '../../vendor/web-llm/web-llm.js';

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = msg => handler.onmessage(msg);
