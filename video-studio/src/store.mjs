// Persistencia en disco: ajustes y trabajos en JSON, vídeos y fotos como archivos.
import { mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export function createStore(dir) {
  const media = join(dir, 'media');
  mkdirSync(media, { recursive: true });
  const configFile = join(dir, 'config.json');
  const jobsFile = join(dir, 'jobs.json');

  const read = (file, fallback) => {
    if (!existsSync(file)) return fallback;
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      renameSync(file, `${file}.danado-${Date.now()}`); // se conserva, no se pisa
      console.error(`Aviso: ${file} estaba dañado; se ha apartado una copia.`);
      return fallback;
    }
  };
  // Escritura atómica: un corte no deja el archivo a medias.
  const write = (file, value) => {
    writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  };

  const config = { falKey: '', comfyUrl: 'http://127.0.0.1:8188', ...read(configFile, {}) };
  const jobs = read(jobsFile, []);

  return {
    config, jobs,
    saveConfig(patch) { Object.assign(config, patch); write(configFile, config); },
    saveJobs: () => write(jobsFile, jobs),
    addJob(job) { jobs.unshift(job); write(jobsFile, jobs); },
    mediaPath: (name) => join(media, name),
    removeJob(job) {
      jobs.splice(jobs.indexOf(job), 1);
      write(jobsFile, jobs);
      for (const name of [job.image, job.video]) if (name) rmSync(join(media, name), { force: true });
    },
  };
}
