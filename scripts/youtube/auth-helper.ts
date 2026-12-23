import path from 'path';
import readline from 'readline';
import dotenv from 'dotenv';
import { google } from 'googleapis';
import { resolveTargetChannels } from './channels-config';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

/**
 * One-time helper to generate an OAuth refresh token for any channel in channels.json.
 * Usage: npm run yt:auth -- --channel=ai-gone-wild
 */
async function main() {
  const [channel] = resolveTargetChannels(false);
  const clientId = process.env[channel.clientIdEnvKey || 'GOOGLE_CLIENT_ID'];
  const clientSecret = process.env[channel.clientSecretEnvKey || 'GOOGLE_CLIENT_SECRET'];

  if (!clientId || !clientSecret) {
    console.error('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env first.');
    process.exit(1);
  }

  const oauth2Client = new google.auth.OAuth2(
    clientId,
    clientSecret,
    'http://localhost'
  );

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
      'https://www.googleapis.com/auth/youtube.force-ssl',
    ],
  });

  console.log(`\nChannel: ${channel.channelName} (${channel.channelHandle})`);
  console.log(`1. Open this URL in your browser and sign in as ${channel.channelHandle}:\n`);
  console.log(authUrl);
  console.log('\n2. After approving, paste the full redirected http://localhost/... URL (or code= value):\n');

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question('Paste URL or code here: ', async (input) => {
    rl.close();
    let code = input.trim();
    if (code.includes('code=')) {
      const match = code.match(/[?&]code=([^&]+)/);
      if (match) code = decodeURIComponent(match[1]);
    }
    const { tokens } = await oauth2Client.getToken(code);
    console.log('\nAdd this to your .env:\n');
    console.log(`${channel.refreshTokenEnvKey}=${tokens.refresh_token}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
