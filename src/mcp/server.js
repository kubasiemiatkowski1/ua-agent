#!/usr/bin/env node
'use strict';

/**
 * A minimal Model Context Protocol server over stdio, with no dependencies, so
 * the protocol is visible: newline-delimited JSON-RPC 2.0 with initialize,
 * tools/list and tools/call. Production uses the official SDK and an HTTP
 * transport with OAuth; the tool definitions stay the same.
 *
 * Try it:  npm run mcp   then paste
 *   {"jsonrpc":"2.0","id":1,"method":"tools/list"}
 */

const readline = require('readline');
const { TOOLS } = require('./tools');

const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'ua-agent', version: '0.1.0' };

function result(id, value) {
  return { jsonrpc: '2.0', id, result: value };
}

function error(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

async function handle(msg, tools = TOOLS) {
  const { id, method, params = {} } = msg;
  const isNotification = id === undefined;

  if (method === 'initialize') {
    return result(id, { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO });
  }
  if (method === 'notifications/initialized' || isNotification) return null;
  if (method === 'ping') return result(id, {});
  if (method === 'tools/list') {
    return result(id, { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  }
  if (method === 'tools/call') {
    const tool = tools.find((t) => t.name === params.name);
    if (!tool) return error(id, -32602, `Unknown tool: ${params.name}`);
    try {
      const text = await tool.handler(params.arguments || {});
      return result(id, { content: [{ type: 'text', text }] });
    } catch (e) {
      return result(id, { content: [{ type: 'text', text: e.message }], isError: true });
    }
  }
  return error(id, -32601, `Method not found: ${method}`);
}

function serve(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let reply;
    try {
      reply = await handle(JSON.parse(line));
    } catch (e) {
      reply = error(null, -32700, 'Parse error');
    }
    if (reply) output.write(`${JSON.stringify(reply)}\n`);
  });
}

if (require.main === module) serve();

module.exports = { handle, serve };
