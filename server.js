import http from 'node:http';
import path from 'node:path';
import express from 'express';
import api from './server/api.js';
import { attachWebSocketServer } from './server/ws.js';

const PORT = process.env.PORT || 3000;
const DIST_DIR = path.join(process.cwd(), 'dist');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use('/api/v2', api);
app.use(express.static(DIST_DIR));
app.use('/*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
});

const server = http.createServer(app);
attachWebSocketServer(server);

server.listen(PORT, () => {
    // eslint-disable-next-line
    console.log(`Messenger - http://localhost:${PORT}/`);
});
