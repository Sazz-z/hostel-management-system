import { createApiApp } from '../src/server/app.ts';

const app = createApiApp({ mountRootFallback: true });

export default app;
