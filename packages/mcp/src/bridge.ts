import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createRequire } from "node:module";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
const token = process.env.MCP_TOKEN;
if (!token) throw new Error("MCP_TOKEN manquant dans l’environnement local.");
const require = createRequire(import.meta.url);
const { readNetworkConfig } = require("../../../scripts/local-https.cjs");
const port = readNetworkConfig()?.upstreamPort ?? 3000;
const client = new Client({ name: "socialplug-stdio", version: "0.2.0" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/api/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }),
);
const server = new Server(
  { name: "socialplug-stdio", version: "0.2.0" },
  { capabilities: { tools: {}, prompts: {} } },
);
server.setRequestHandler(ListToolsRequestSchema, () => client.listTools());
server.setRequestHandler(CallToolRequestSchema, (request) =>
  client.callTool(request.params),
);
server.setRequestHandler(ListPromptsRequestSchema, () => client.listPrompts());
server.setRequestHandler(GetPromptRequestSchema, (request) =>
  client.getPrompt(request.params),
);
await server.connect(new StdioServerTransport());
