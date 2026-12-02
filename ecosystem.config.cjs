const path = require("node:path");
const { readNetworkConfig } = require("./scripts/local-https.cjs");
const network = readNetworkConfig();
const webPort = network?.upstreamPort ?? 3000;
const localEnvironment = network ? { APP_ORIGIN: network.origin } : {};
const common = { cwd: __dirname, autorestart: true, max_restarts: 10, restart_delay: 5000, windowsHide: true, time: true };
module.exports = { apps: [
  { ...common, name: "socialplug-web", script: path.join(__dirname, "apps/web/node_modules/next/dist/bin/next"), args: `start --hostname 127.0.0.1 --port ${webPort}`, cwd: path.join(__dirname, "apps/web"), env: { NODE_ENV: "production", ...localEnvironment } },
  { ...common, name: "socialplug-worker", script: "apps/worker/dist/index.js", node_args: "--env-file=.env", env: { NODE_ENV: "production", ...localEnvironment } },
  ...(network ? [{ ...common, name: "socialplug-https", script: "scripts/local-https.cjs", env: { NODE_ENV: "production" } }] : [])
] };
