import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { getRuntime, setRuntimeByName } from "../src/core/runtime.js";

afterEach(() => {
  vi.unstubAllEnvs();
  setRuntimeByName("ollama");
});

it.each([["mlx-lm", "MLX_LM"], ["vllm", "VLLM"]])("uses only the selected %s loopback server and records reasoning and usage", async (backend, prefix) => {
  const calls: string[] = [];
  const server = createServer(async (req, res) => {
    calls.push(req.url ?? "");
    if (req.headers.authorization !== "Bearer fixture") return res.writeHead(401).end();
    if (req.url === "/v1/models") {
      const data = [{id: "org/test"}];
      if (backend === "vllm") data.push({id: "secondary-alias"});
      return res.end(JSON.stringify({data}));
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    if (request.model !== "org/test" || !request.chat_template_kwargs.enable_thinking) return res.writeHead(400).end();
    const message = { reasoning: "thinking", content: "ok" };
    const usage = { completion_tokens: 7, prompt_tokens: 4 };
    if (!request.stream) return res.end(JSON.stringify({ model: request.model, choices: [{message}], usage }));
    res.write('data: ' + JSON.stringify({ model: request.model, choices: [{delta: message}] }) + '\n\n');
    res.end('data: ' + JSON.stringify({ choices: [], usage }) + '\n\ndata: [DONE]\n\n');
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing port");
    vi.stubEnv(prefix + "_BASE_URL", "http://127.0.0.1:" + address.port);
    vi.stubEnv(prefix + "_API_KEY", "fixture");
    vi.stubEnv("LLAMA_CPP_API_KEY", "different");
    setRuntimeByName(backend);
    const runtime = getRuntime();
    expect(await runtime.listModels()).toMatchObject([{name: "org/test", modelFormat: "unknown"}]);
    const expected = { response: "ok", thinking: "thinking", evalCount: 7, promptEvalCount: 4 };
    expect(await runtime.generate("org/test", "test", {think:true})).toMatchObject(expected);
    expect(await runtime.generateStream("org/test", "test", {}, {think:true})).toMatchObject(expected);
    await runtime.unloadModel("org/test");
    expect(calls).toEqual(["/v1/models", "/v1/chat/completions", "/v1/chat/completions"]);
    vi.stubEnv(prefix + "_BASE_URL", "https://example.org");
    await expect(runtime.listModels()).rejects.toThrow("loopback");
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
