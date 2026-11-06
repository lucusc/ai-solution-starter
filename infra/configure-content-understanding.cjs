const { spawnSync } = require('node:child_process');
const dns = require('node:dns').promises;
const net = require('node:net');
const path = require('node:path');

const keys = ['defaultCompletion', 'alternateCompletion', 'embedding'];
const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function run(command, args) {
  if (process.platform === 'win32' && command === 'az') {
    // az is a .cmd on Windows; use PowerShell's argument handling, not cmd shell interpolation.
    const script = `& az ${args.map((arg) => `'${arg.replaceAll("'", "''")}'`).join(' ')}; exit $LASTEXITCODE`;
    return spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')], {
      encoding: 'utf8', timeout: 120000, windowsHide: true,
    });
  }
  return spawnSync(command, args, {
    encoding: 'utf8', timeout: args.includes('-Apply') ? 300000 : 120000, windowsHide: true,
  });
}

function privateAddress(address) {
  if (net.isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return net.isIP(address) === 6 && /^f[cd]/i.test(address);
}

function required(environment, name, pattern) {
  const value = environment[name];
  if (typeof value !== 'string' || !value || value !== value.trim() || !pattern.test(value)) {
    throw new Error(`Required hook input is missing or invalid: ${name}. Select the exact environment and target explicitly.`);
  }
  return value;
}

function output(deployment, name) {
  const entry = deployment.properties?.outputs?.[name];
  if (!entry || !Object.hasOwn(entry, 'value')) {
    throw new Error(`Selected root deployment is missing required output: ${name}. Reprovision the approved infrastructure for this target.`);
  }
  return entry.value;
}

async function configure({
  environment = process.env, execute = run, lookup = dns.lookup, log = console.log,
} = {}) {
  const enabled = environment.INFRA_CONFIGURE_CONTENT_UNDERSTANDING_DEFAULTS;
  if (enabled === undefined || enabled === 'false') {
    log('Content Understanding defaults configuration skipped (INFRA_CONFIGURE_CONTENT_UNDERSTANDING_DEFAULTS is false or unset). No Azure requests were sent.');
    return;
  }
  if (enabled !== 'true') {
    throw new Error('INFRA_CONFIGURE_CONTENT_UNDERSTANDING_DEFAULTS must be exactly true or false.');
  }
  const envName = required(environment, 'AZURE_ENV_NAME', /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
  const stage = required(environment, 'DEPLOYMENT_STAGE', /^(dev|prd)$/);
  const subscription = required(environment, 'AZURE_SUBSCRIPTION_ID', guid);
  const resourceGroup = required(environment, 'AZURE_RESOURCE_GROUP', /^[a-zA-Z0-9_().-]{1,90}$/);
  if (resourceGroup.endsWith('.')) throw new Error('AZURE_RESOURCE_GROUP must not end in a period.');

  function invoke(command, args, description) {
    const result = execute(command, args);
    if (result.error || result.status !== 0) {
      throw new Error(`${description} failed. Check dependencies, Azure sign-in, target permissions and private network connectivity. CLI output is suppressed to protect authentication details.`);
    }
    return result.stdout;
  }
  invoke('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
    'if ($PSVersionTable.PSVersion.Major -lt 7) { exit 1 }'], 'PowerShell 7 dependency check');
  invoke('az', ['version', '--only-show-errors', '--output', 'json'], 'Azure CLI dependency check');
  function query(args, description) {
    const text = invoke('az', [...args, '--subscription', subscription, '--only-show-errors', '--output', 'json'], description);
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`${description} returned malformed JSON.`);
    }
  }
  const prefix = `/subscriptions/${subscription}/resourceGroups/${resourceGroup}`;
  const rootPrefix = `${prefix}/providers/Microsoft.Resources/deployments/`;
  const roots = query(['deployment', 'group', 'list', '--resource-group', resourceGroup], 'Root deployment lookup');
  if (!Array.isArray(roots)) throw new Error('Root deployment lookup returned malformed data.');
  const candidates = roots.filter((item) => {
    if (typeof item?.name !== 'string' || item.properties?.provisioningState !== 'Succeeded') return false;
    // azd appends Unix seconds and truncates names to ARM's 64-character limit.
    // A broad environment-prefix match would also select another hyphenated environment.
    const suffix = item.name.match(/-([0-9]{10,13})$/)?.[1];
    const generated = suffix && `${envName}-${suffix}`;
    return item.name === envName || (generated && item.name === generated.slice(-64)
      && (generated.length <= 64 || item.tags?.['azd-env-name'] === envName));
  });
  for (const item of candidates) {
    if (typeof item.id !== 'string' || item.id.toLowerCase() !== `${rootPrefix}${item.name}`.toLowerCase()
      || !/^[a-zA-Z0-9_().-]{1,64}$/.test(item.name)
      || !Number.isFinite(Date.parse(item.properties.timestamp))) {
      throw new Error('Root deployment lookup contains a foreign resource ID, invalid name or invalid timestamp.');
    }
    if (item.tags?.['azd-env-name'] !== undefined && item.tags['azd-env-name'] !== envName) {
      throw new Error('Root deployment carries a foreign azd environment tag.');
    }
  }
  candidates.sort((a, b) => Date.parse(b.properties.timestamp) - Date.parse(a.properties.timestamp)
    || b.name.localeCompare(a.name));
  let deployment;
  for (const candidate of candidates) {
    const selected = query(['deployment', 'group', 'show', '--resource-group', resourceGroup,
      '--name', candidate.name], 'Selected root deployment lookup');
    if (!selected || selected.id?.toLowerCase() !== candidate.id.toLowerCase()
      || selected.name !== candidate.name || selected.properties?.provisioningState !== 'Succeeded') {
      throw new Error('Selected root deployment has a foreign origin or is not successful.');
    }
    const target = output(selected, 'deploymentTarget');
    if (!target || typeof target !== 'object'
      || typeof target.subscriptionId !== 'string' || target.subscriptionId.toLowerCase() !== subscription.toLowerCase()
      || typeof target.resourceGroupName !== 'string' || target.resourceGroupName.toLowerCase() !== resourceGroup.toLowerCase()
      || (target.requestedSubscriptionId !== undefined
        && (typeof target.requestedSubscriptionId !== 'string' || target.requestedSubscriptionId.toLowerCase() !== subscription.toLowerCase()))
      || (target.requestedResourceGroupName !== undefined
        && (typeof target.requestedResourceGroupName !== 'string' || target.requestedResourceGroupName.toLowerCase() !== resourceGroup.toLowerCase()))) {
      throw new Error('Selected root deployment target is missing or foreign. Refusing to configure defaults.');
    }
    if (target.environment !== stage) continue;
    deployment = selected;
    break;
  }
  if (!deployment) throw new Error('No successful root deployment matches the exact azd environment, deployment stage, subscription and resource group.');
  const models = output(deployment, 'contentUnderstandingModels');
  const deployments = output(deployment, 'contentUnderstandingModelDeployments');
  if (!models || typeof models !== 'object' || Array.isArray(models)
    || !deployments || typeof deployments !== 'object' || Array.isArray(deployments)) {
    throw new Error('Selected root deployment has malformed Content Understanding model/deployment objects.');
  }
  for (const key of keys) {
    if (typeof models?.[key] !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,127}$/.test(models[key])
      || models[key].startsWith('prebuilt-analyzer-')
      || typeof deployments?.[key] !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(deployments[key])) {
      throw new Error(`Selected root deployment has missing or invalid Content Understanding model/deployment data: ${key}.`);
    }
  }
  if (new Set(keys.map((key) => models[key])).size !== 3
    || new Set(keys.map((key) => deployments[key])).size !== 3) {
    throw new Error('Content Understanding model and deployment names must be distinct.');
  }
  const resourceId = output(deployment, 'foundryResourceId');
  const accountPrefix = `${prefix}/providers/Microsoft.CognitiveServices/accounts/`;
  if (typeof resourceId !== 'string' || !resourceId.toLowerCase().startsWith(accountPrefix.toLowerCase())
    || !/^[a-zA-Z0-9][a-zA-Z0-9-]{1,63}$/.test(resourceId.slice(accountPrefix.length))) {
    throw new Error('Foundry resource output has a foreign or invalid resource ID.');
  }
  const account = resourceId.slice(accountPrefix.length);
  let endpoint;
  try { endpoint = new URL(output(deployment, 'foundryEndpoint')); } catch {
    throw new Error('Foundry endpoint output is missing or malformed.');
  }
  if (endpoint.protocol !== 'https:' || endpoint.hostname !== `${account.toLowerCase()}.services.ai.azure.com`
    || endpoint.port || endpoint.username || endpoint.password || endpoint.search || endpoint.hash
    || endpoint.pathname !== '/') {
    throw new Error('Foundry endpoint output does not match the deployed Foundry resource origin.');
  }
  const live = query(['cognitiveservices', 'account', 'deployment', 'list',
    '--resource-group', resourceGroup, '--name', account], 'Deployed Foundry model lookup');
  if (!Array.isArray(live)) throw new Error('Deployed Foundry model lookup returned malformed data.');
  for (const key of keys) {
    const item = live.find((entry) => entry?.name === deployments[key]);
    if (!item || item.id?.toLowerCase() !== `${resourceId}/deployments/${deployments[key]}`.toLowerCase()
      || item.properties?.model?.name !== models[key] || item.properties?.provisioningState !== 'Succeeded') {
      throw new Error(`Deployed Foundry model does not match root outputs or is not ready: ${key}. No defaults were changed.`);
    }
  }
  let addresses;
  try { addresses = await lookup(endpoint.hostname, { all: true }); } catch {
    throw new Error('Foundry private DNS resolution failed. Run the hook from the approved private network; do not enable public access.');
  }
  if (!Array.isArray(addresses) || !addresses.length || addresses.some((entry) => !privateAddress(entry.address))) {
    throw new Error('Foundry endpoint must resolve exclusively to private IP addresses before defaults are applied. Use the approved private network; do not enable public access.');
  }
  const args = ['-NoProfile', '-NonInteractive', '-File',
    path.join(__dirname, 'Set-ContentUnderstandingDefault.ps1'),
    '-Endpoint', endpoint.href, '-SubscriptionId', subscription];
  for (const [key, parameter] of [
    ['defaultCompletion', 'DefaultCompletion'], ['alternateCompletion', 'AlternateCompletion'], ['embedding', 'Embedding'],
  ]) args.push(`-${parameter}ModelName`, models[key], `-${parameter}DeploymentName`, deployments[key]);
  args.push('-Apply', '-Confirm:$false');
  log(`Infrastructure provisioning succeeded. Configuring Content Understanding defaults for the explicitly selected ${envName}/${stage} target.`);
  const applied = execute('pwsh', args);
  if (applied.error || applied.status !== 0) {
    const diagnostic = `${applied.stdout || ''}\n${applied.stderr || ''}`;
    const status = diagnostic.match(/HTTP (400|401|403|404|408|409|429|500|502|503|504|unknown)\b/);
    const reason = status ? `HTTP ${status[1]}`
      : /CU_DEFAULTS_MALFORMED_RESPONSE/.test(diagnostic) ? 'malformed service response'
        : /CU_DEFAULTS_READBACK_MISMATCH/.test(diagnostic) ? 'readback verification mismatch'
          : 'helper or dependency failure';
    throw new Error(`Content Understanding defaults apply/readback failed (${reason}). Verify private connectivity, readiness, permissions and support for the exact deployed models and API 2026-06-01-preview. CLI output is suppressed to protect authentication details.`);
  }
  log('Content Understanding defaults configured successfully (idempotent apply/readback completed).');
}

if (require.main === module) {
  const operation = process.argv.length === 2 ? configure()
    : Promise.reject(new Error('Usage: node ./infra/configure-content-understanding.cjs'));
  operation.catch((error) => {
    console.error(`Infrastructure provision may have succeeded, but Content Understanding postprovision configuration failed: ${error.message} Rerun this hook with the same explicit target after resolving the failure; applying defaults is idempotent. Infrastructure is not rolled back.`);
    process.exitCode = 1;
  });
}

module.exports = { configure, privateAddress };
