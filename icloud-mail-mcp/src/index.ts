#!/usr/bin/env node
// Local (stdio) mode: launched by Claude Desktop, e.g. from the .mcpb bundle.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { ICloudMail } from "./mail.js";
import { createMcpServer } from "./tools.js";

const config = loadConfig();
const server = createMcpServer(new ICloudMail(config));
await server.connect(new StdioServerTransport());
console.error(`icloud-mail MCP server running for ${config.email}`);
