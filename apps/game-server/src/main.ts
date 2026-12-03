import { bootReport } from './index';
import { startServer } from './server';
import { storesFromEnv } from './store-config';

const report = bootReport();
for (const line of report.lines) console.log(line);
if (!report.ok) process.exit(1);

const port = Number(process.env.PORT ?? 8787);
storesFromEnv(process.env)
  .then((stores) => startServer({ port, stores }))
  .then((server) => {
    console.log(`listening on ws://localhost:${server.port} | health http://localhost:${server.port}/health | store ${server.rooms.store.label}`);
    const shutdown = (): void => {
      console.log('shutting down: saving rooms');
      void server.close().then(() => process.exit(0));
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  })
  .catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
