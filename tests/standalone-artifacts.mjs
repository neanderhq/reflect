import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const workspacePolicy = readFileSync('pnpm-workspace.yaml', 'utf8');
assert.doesNotMatch(workspacePolicy, /^dangerouslyAllowAllBuilds\s*:/m,
  'Dependency lifecycle hooks must require explicit approval');
assert.match(workspacePolicy, /^allowBuilds\s*:/m,
  'Declare the reviewed dependency build allowlist in pnpm-workspace.yaml');

const dockerInstructions = readFileSync('.neander/Dockerfile', 'utf8').split(/\r?\n/);
const install = dockerInstructions.indexOf('RUN pnpm install --frozen-lockfile');
assert.ok(install > 0 && dockerInstructions.slice(0, install).some(
  line => line.startsWith('COPY ') && line.split(/\s+/).includes('pnpm-workspace.yaml'),
), 'Copy the workspace build allowlist before installing dependencies in Docker');

const root='.next/standalone';
assert.ok(existsSync(join(root,'server.js')),'Build standalone output before this check');
function inspect(folder){
 for(const item of readdirSync(folder,{withFileTypes:true})){
  assert.ok(!['.pglite','.test-data','.env','.env.local','.env.production','.env.development'].includes(item.name),`Forbidden local artifact in standalone output: ${item.name}`);
  if(item.isDirectory())inspect(join(folder,item.name));
 }
}
inspect(root);
console.log('PASS: standalone server exists; no synthetic databases, test backups or local environment files in packaged output.');
