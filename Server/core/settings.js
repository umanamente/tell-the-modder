import { openChannels } from './channels/index.js';

/** The settings of the author. `env` holds the variables of the Worker or of the process. */
export const readSettings = env => ({
  repository: env.REPOSITORY,
  githubToken: env.GITHUB_TOKEN,
  channels: openChannels(env),
  perSenderDaily: Number(env.PER_SENDER_DAILY || 5),
  totalDaily: Number(env.TOTAL_DAILY || 200),
  archiveBytes: Number(env.ARCHIVE_BYTES || 10485760),
  archiveDays: Number(env.ARCHIVE_DAYS || 90),
});
