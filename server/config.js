// Impostazioni lette dall'ambiente. Su Railway si ricavano da sole.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function readConfig(env = process.env) {
  const railway = !!env.RAILWAY_PROJECT_ID, volume = env.RAILWAY_VOLUME_MOUNT_PATH;
  // Senza volume il database sparirebbe a ogni aggiornamento: meglio non partire affatto.
  if (railway && !volume && !env.DB_FILE) throw new Error('Manca il volume: su Railway aggiungi un Volume al servizio (mount path /data) e ripubblica.');
  const file = env.DB_FILE || join(volume || fileURLToPath(new URL('../data', import.meta.url)), 'quests.db');
  return {
    file, backups: join(dirname(file), 'backups'), port: Number(env.PORT) || 8080,
    secure: env.SECURE !== '0', // SECURE=0 solo per prove locali senza HTTPS
    trustProxy: railway || env.TRUST_PROXY === '1',
  };
}
