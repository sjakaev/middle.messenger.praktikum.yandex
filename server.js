import http from 'node:http';
import path from 'node:path';
import express from 'express';
import api from './server/api.js';
import { attachWebSocketServer } from './server/ws.js';
import { securityHeaders } from './server/security.js';

const PORT = process.env.PORT || 3000;
const DIST_DIR = path.join(process.cwd(), 'dist');
const WEEK_SECONDS = 7 * 24 * 60 * 60;

// Vite puts a hash into the names in /assets: those files never change.
// The page, the service worker and the manifest must always be fresh.
function cacheHeaders(res, filePath) {
    const name = path.relative(DIST_DIR, filePath);
    if (name.startsWith('assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (/^(index\.html|sw\.js|manifest\.webmanifest)$/.test(name)) {
        res.setHeader('Cache-Control', 'no-cache');
    } else {
        res.setHeader('Cache-Control', `public, max-age=${WEEK_SECONDS}`);
    }
}

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeaders);

app.use('/api/v2', api);
app.use(express.static(DIST_DIR, { setHeaders: cacheHeaders }));
app.use('/*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST_DIR, 'index.html'));
});

const server = http.createServer(app);
attachWebSocketServer(server);

server.listen(PORT, () => {
    // eslint-disable-next-line
    console.log(`Messenger - http://localhost:${PORT}/`);
});
