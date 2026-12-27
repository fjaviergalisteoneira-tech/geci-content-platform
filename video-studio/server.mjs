import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/app.mjs';

const port = Number(process.env.PORT) || 4400;
const url = `http://127.0.0.1:${port}`;
const openBrowser = () => {
  if (!process.argv.includes('--open')) return;
  const [cmd, args] = { win32: ['cmd', ['/c', 'start', '', url]], darwin: ['open', [url]] }[process.platform] || ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
};

const server = createApp({ dataDir: fileURLToPath(new URL('./data/', import.meta.url)) });
server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.error(`El puerto ${port} ya está en uso. Quizá la app ya está abierta en ${url}`);
  openBrowser();
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Estudio de vídeo abierto en ${url}\nDeja esta ventana abierta. Para cerrar la app: Ctrl+C.`);
  openBrowser();
});
