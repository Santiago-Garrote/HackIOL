/**
 * Headless check that the stored OAuth state works from a fresh process:
 *   npm run smoke
 * Calls only the read-only `get_balance` tool and prints the ARS/USD T0 cash.
 */
import { connectIolMcp } from '../src/mcp/connect.js';

const client = await connectIolMcp();
try {
  const res = await client.callTool({ name: 'get_balance', arguments: {} });
  if (res.isError) throw new Error(`get_balance returned a tool error`);
  const content = res.content as Array<{ type: string; text?: string }>;
  const balance = (res.structuredContent ?? JSON.parse(content.find((c) => c.type === 'text')?.text ?? '{}')) as {
    arg_ars?: { available?: { t0?: number } };
    arg_usd?: { available?: { t0?: number } };
  };
  console.log('get_balance OK', {
    ars_available_t0: balance.arg_ars?.available?.t0,
    usd_available_t0: balance.arg_usd?.available?.t0,
  });
} finally {
  await client.close();
}
