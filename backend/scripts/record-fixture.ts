/**
 * Records a live response of a READ-ONLY MCP tool as a fixture for FixtureMcpClient.
 *   npm run record-fixture -- <tool> ['<json args>']
 *   npm run record-fixture -- get_balance
 *   npm run record-fixture -- get_asset_quote '{"symbol":"AL30","market":"BCBA"}'
 * Writes backend/fixtures/mcp/<tool>.json, or <tool>__<argsKey>.json when args are given.
 * Needs `npm run login` once. Refuses any tool that is not get_* (or a pure simulation).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { argsKey, DEFAULT_FIXTURES_DIR } from '../src/mcp/fixture-client.js';
import { LiveMcpClient } from '../src/mcp/live-client.js';

const READ_ONLY = /^(get_|simulate_)/;

const [tool, rawArgs] = process.argv.slice(2);
if (!tool) {
  console.error("Usage: npm run record-fixture -- <tool> ['<json args>']");
  process.exit(2);
}
if (!READ_ONLY.test(tool)) {
  console.error(`Refusing "${tool}": only read-only get_* / simulate_* tools can be recorded.`);
  process.exit(2);
}
const args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};

const client = new LiveMcpClient();
try {
  const result = await client.callTool(tool, args);
  const key = argsKey(args);
  const file = join(DEFAULT_FIXTURES_DIR, key ? `${tool}__${key}.json` : `${tool}.json`);
  await mkdir(DEFAULT_FIXTURES_DIR, { recursive: true });
  await writeFile(file, JSON.stringify(result, null, 2) + '\n');
  console.log(`Recorded ${tool} → ${file}`);
} finally {
  await client.close();
}
