// Ask panel inference worker (module worker). Keeps model loading and generation off the page's main thread.
// Messages in:  {id, type: 'load', runtime: 'webllm'|'tfjs'|'wllama'|'embed', model, lib, opts}
//               {id, type: 'gen', messages, schema, maxTokens}   -> {id, ok, text, ms, tokens}
//               {id, type: 'embed', texts}                       -> {id, ok, vectors}
//               {id, type: 'unload'}
// Messages out: {type: 'progress', loaded, total, text} while loading.
let RT = null, MID = '', engine = null, tok = null, model = null, SOP = null, extractor = null;
const post = (m) => self.postMessage(m);
const heap = () => (self.performance && performance.memory ? performance.memory.usedJSHeapSize : null);

async function load({runtime, model: id, lib, opts = {}}) {
  RT = runtime; MID = id || '';
  if (runtime === 'webllm') {
    const webllm = await import(lib);
    engine = new webllm.MLCEngine({initProgressCallback: r => post({type: 'progress', loaded: r.progress, total: 1, text: r.text})});
    await engine.reload(id, {context_window_size: 2048});
    return {gpu: await engine.getGPUVendor().catch(() => null)};
  }
  if (runtime === 'tfjs' || runtime === 'embed') {
    const T = await import(lib);
    T.env.allowLocalModels = false;
    const progress_callback = p => { if (p.status === 'progress') post({type: 'progress', loaded: p.loaded, total: p.total, text: p.file}); };
    const device = opts.device || 'webgpu';
    if (runtime === 'embed') { extractor = await T.pipeline('feature-extraction', id, {device, dtype: opts.dtype || 'q8', progress_callback}); return {device}; }
    tok = await T.AutoTokenizer.from_pretrained(id, {progress_callback});
    model = await T.AutoModelForCausalLM.from_pretrained(id, {device, dtype: opts.dtype || 'q4f16', progress_callback});
    if (opts.structured) { const so = await import(opts.structured); SOP = so.StructuredOutputProcessor; }
    return {device};
  }
  if (runtime === 'wllama') {
    const W = await import(lib);
    engine = new W.Wllama({default: opts.wasm}, {suppressNativeLog: true});
    await engine.loadModelFromHF({repo: opts.repo, file: opts.file}, {n_ctx: 2048, n_gpu_layers: opts.gpu === false ? 0 : 999, progressCallback: ({loaded, total}) => post({type: 'progress', loaded, total})});
    return {};
  }
  throw new Error('unknown runtime ' + runtime);
}

async function gen({messages, schema, maxTokens = 220}) {
  const t0 = performance.now();
  if (RT === 'webllm') {
    const r = await engine.chat.completions.create({messages, temperature: 0, max_tokens: maxTokens,
      response_format: schema ? {type: 'json_object', schema: JSON.stringify(schema)} : undefined,
      // Qwen3 / Qwen3.5 only: skip the thinking block (WebLLM inserts an empty one); other models never saw those tokens
      ...(/qwen3/i.test(MID) ? {extra_body: {enable_thinking: false}} : {})});
    return {text: r.choices[0].message.content, tokens: r.usage && r.usage.completion_tokens, prompt: r.usage && r.usage.prompt_tokens, ms: performance.now() - t0};
  }
  if (RT === 'tfjs') {
    const inputs = tok.apply_chat_template(messages, {add_generation_prompt: true, return_dict: true, enable_thinking: false});
    const args = {...inputs, max_new_tokens: maxTokens, do_sample: false};
    if (schema && SOP) args.logits_processor = [new SOP(tok, {type: 'json_schema', json_schema: schema})];
    const out = await model.generate(args);
    const n = inputs.input_ids.dims[1];
    const ids = out.slice(null, [n, null]);
    const text = tok.batch_decode(ids, {skip_special_tokens: true})[0];
    return {text, tokens: ids.dims[1], prompt: n, ms: performance.now() - t0};
  }
  if (RT === 'wllama') {
    const r = await engine.createChatCompletion({messages, max_tokens: maxTokens, temperature: 0,
      response_format: schema ? {type: 'json_schema', json_schema: {name: 'query', schema, strict: true}} : undefined});
    return {text: r.choices[0].message.content, tokens: r.usage && r.usage.completion_tokens, ms: performance.now() - t0};
  }
  throw new Error('no model loaded');
}

self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    let out;
    if (m.type === 'load') out = await load(m);
    else if (m.type === 'gen') out = await gen(m);
    else if (m.type === 'embed') {
      const r = await extractor(m.texts, {pooling: 'mean', normalize: true});
      out = {vectors: r.tolist()};
    } else if (m.type === 'unload') {
      if (engine && engine.unload) await engine.unload(); if (engine && engine.exit) await engine.exit();
      if (model && model.dispose) await model.dispose();
      engine = model = tok = extractor = null; out = {};
    }
    post({id: m.id, ok: true, heap: heap(), ...out});
  } catch (err) {
    post({id: m.id, ok: false, error: String(err && err.message || err)});
  }
};
