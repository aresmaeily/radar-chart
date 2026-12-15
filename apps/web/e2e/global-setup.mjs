import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../build.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

function ping(url) {
  return new Promise((resolve) => {
    const req = get(url, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => { req.destroy(); resolve(false); });
  });
}

/**
 * Every E2E run tests the shipped static build, never the source tree. The
 * server is a dependency-free node script bound to 127.0.0.1.
 */
export default async function globalSetup() {
  await build({ quiet: true });
  const port = process.env.E2E_PORT ?? '4733';
  const server = spawn(process.execPath, [join(HERE, 'serve.mjs')], { env: { ...process.env, E2E_PORT: port }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}/index.html`;
  for (let i = 0; i < 100; i += 1) {
    if (await ping(url)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!(await ping(url))) throw new Error(`static server did not start on ${url}`);
  return async () => { server.kill(); };
}
