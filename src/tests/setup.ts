// Vitest global setup.
// Loads environment variables from .env.local so DATABASE_URL and other secrets
// are available to tests, then refuses to continue if DATABASE_URL points
// anywhere but this machine (several unit tests write to it).
import net from 'node:net';
import { config } from 'dotenv';
import { assertTestDatabaseIsLocal } from './local-db/guard';

config({ path: '.env.local', quiet: true });
assertTestDatabaseIsLocal(process.env);

// No test talks to the outside: every client (fetch, https, pg) opens its
// connection here, so a forgotten mock fails instead of calling a real service.
const LOCAL = new Set(['localhost', '127.0.0.1', '::1', 'db.localtest.me']);
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
  const first = (Array.isArray(args[0]) ? args[0][0] : args[0]) as { host?: string; path?: string } | number | string;
  const host = typeof first === 'object' ? first?.host : typeof args[1] === 'string' ? args[1] : undefined;
  if (host && !LOCAL.has(host)) {
    process.nextTick(() => this.destroy(new Error(`Tests may not connect to ${host}: mock it.`)));
    return this;
  }
  return Reflect.apply(connect, this, args);
} as typeof connect;
