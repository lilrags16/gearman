import http from 'node:http';
import { createRequestHandler } from './app.mjs';
import { config, validateConfig } from './config.mjs';
import { openDatabase } from './database.mjs';

validateConfig(config);
const database = openDatabase(config.databasePath);
const server = http.createServer(createRequestHandler({ database, config }));

server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 5_000;
server.maxRequestsPerSocket = 1_000;

server.listen(config.port, config.host, () => {
  console.log(`Gearman API listening on http://${config.host}:${config.port}${config.basePath}`);
});

// Let in-flight requests finish before closing SQLite. The fallback
// deadline fits within the systemd stop timeout.
function shutdown(signal) {
  console.log(`Received ${signal}; closing Gearman API.`);
  server.close(() => {
    database.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
