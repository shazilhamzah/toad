const fs = require('node:fs');
const path = require('node:path');

const ENV_PATH = '/root/n8n-server/.env';

function loadEnvFile(filePath) {
  const result = {};
  if (!fs.existsSync(filePath)) {
    return result;
  }
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

const fileEnv = loadEnvFile(ENV_PATH);
const enhancedPath = '/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

module.exports = {
  apps: [
    {
      name: 'n8n',
      script: 'n8n',
      args: 'start',
      // Less memory: a smaller heap, and none of the n8n parts that no workflow here uses.
      node_args: '--max-old-space-size=768 --max-semi-space-size=8',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      restart_delay: 5000,
      env: {
        MALLOC_ARENA_MAX: '2',
        ...fileEnv,
        N8N_HOST: '0.0.0.0',
        N8N_PORT: '5678',
        N8N_SECURE_COOKIE: 'false',
        WEBHOOK_URL: 'http://localhost:5678/',
        N8N_WEBHOOK_URL: 'http://localhost:5678/',
        NODES_EXCLUDE: '[]',
        N8N_RESTRICT_FILE_ACCESS_TO: '/root/n8n-backups;/root/.n8n-files;/root/n8n-server/workspace',
        GENERIC_TIMEZONE: 'Asia/Karachi',
        TZ: 'Asia/Karachi',
        N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS: 'true',
        DB_SQLITE_POOL_SIZE: '3',
        DB_SQLITE_VACUUM_ON_STARTUP: 'true',
        EXECUTIONS_DATA_PRUNE: 'true',
        EXECUTIONS_DATA_MAX_AGE: '168',
        N8N_DIAGNOSTICS_ENABLED: 'false',
        N8N_DISABLED_MODULES:
          'insights,external-secrets,community-packages,mcp,mcp-discovery,provisioning,source-control,dynamic-credentials,chat-hub,sso-oidc,sso-saml,log-streaming,ldap,quick-connect,workflow-builder,otel,token-exchange,instance-ai,agents,agent-evals,mcp-registry,workflow-reviews,inbox,promotions',
        N8N_RUNNERS_MAX_OLD_SPACE_SIZE: '256',
        N8N_PERSONALIZATION_ENABLED: 'false',
        PATH: enhancedPath,
      },
    },
    {
      name: 'discord-bridge',
      script: path.posix.join('/root/n8n-server/discord-bridge', 'index.js'),
      node_args: '--max-old-space-size=256',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '5s',
      restart_delay: 3000,
      env: {
        MALLOC_ARENA_MAX: '2',
        ...fileEnv,
        BRIDGE_HOST: '127.0.0.1',
        BRIDGE_PORT: '3456',
        N8N_REPLY_WEBHOOK_URL: 'http://127.0.0.1:5678/webhook/discord-reply',
        STATE_DB_PATH: '/root/n8n-server/state.db',
      },
    },
    {
      name: 'duet-agent',
      script: path.posix.join('/root/n8n-server/duet-agent', 'index.js'),
      node_args: '--max-old-space-size=192',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '20s',
      restart_delay: 5000,
      env: {
        MALLOC_ARENA_MAX: '2',
        // Only what it needs: no Discord tokens or n8n encryption key.
        AGENT_READ_ONLY: process.env.AGENT_READ_ONLY || fileEnv.AGENT_READ_ONLY || '',
        BRIDGE_SHARED_SECRET: fileEnv.BRIDGE_SHARED_SECRET || '',
        STATE_DB_PATH: '/root/n8n-server/state.db',
        PATH: enhancedPath,
      },
    },
    {
      // Toad's own Tailscale device ("toad"). It gives the app a private https address.
      name: 'tailscale',
      script: '/root/n8n-server/toad-tailscale.sh',
      interpreter: 'none',
      autorestart: true,
      max_restarts: 50,
      min_uptime: '10s',
      restart_delay: 5000,
    },
    {
      // Speech for calls. Kept on the phone's two fast cores: that makes it about 2.5 times quicker.
      name: 'toad-voice',
      script: '/usr/bin/taskset',
      args: '-c 6,7 node /root/n8n-server/toad-voice/index.js',
      interpreter: 'none',
      autorestart: true,
      max_restarts: 1000, // it restarts itself after calls to free the speech models' memory
      min_uptime: '5s',
      restart_delay: 3000,
      env: {
        MALLOC_ARENA_MAX: '2',
        VOICE_PORT: '3459',
        LD_LIBRARY_PATH: '/root/n8n-server/toad-voice/node_modules/sherpa-onnx-linux-arm64',
        BRIDGE_SHARED_SECRET: fileEnv.BRIDGE_SHARED_SECRET || '',
        TZ: 'Asia/Karachi',
        PATH: enhancedPath,
      },
    },
    {
      name: 'toad-app',
      script: path.posix.join('/root/n8n-server/toad-app', 'index.js'),
      node_args: '--max-old-space-size=160',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      restart_delay: 5000,
      env: {
        MALLOC_ARENA_MAX: '2',
        // Listens only on this phone and its Tailscale address, never on Wi-Fi.
        TOAD_PORT: '3458',
        TOAD_HOSTS: fileEnv.TOAD_HOSTS || '127.0.0.1,100.64.0.10',
        TOAD_ALLOWED_HOSTS:
          fileEnv.TOAD_ALLOWED_HOSTS ||
          'localhost,127.0.0.1,100.64.0.10,my-phone,my-phone.example.ts.net,toad.example.ts.net',
        TOAD_SECURE_FILE: '/root/n8n-server/.toad-secure-url',
        TOAD_PUSH_FILE: '/root/n8n-server/.toad-push.json',
        VOICE_PORT: '3459',
        APP_DIR: '/root/n8n-server/app',
        WORKSPACE_DIR: '/root/n8n-server/workspace',
        BATTERY_FILE: '/root/n8n-server/.battery.json',
        TOAD_AUTH_FILE: '/root/n8n-server/.toad-auth.json',
        TOAD_SETUP_FILE: '/root/n8n-server/.toad-setup',
        BRIDGE_SHARED_SECRET: fileEnv.BRIDGE_SHARED_SECRET || '',
        TZ: 'Asia/Karachi',
      },
    },
  ],
};
