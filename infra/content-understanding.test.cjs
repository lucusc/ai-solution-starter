const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { configure, privateAddress } = require('./configure-content-understanding.cjs');

const subscription = '11111111-1111-4111-8111-111111111111';
const group = 'rg-synthetic-cu';
const prefix = `/subscriptions/${subscription}/resourceGroups/${group}`;
const accountId = `${prefix}/providers/Microsoft.CognitiveServices/accounts/synthetic-foundry`;
const models = { defaultCompletion: 'synthetic-completion', alternateCompletion: 'synthetic-alternate', embedding: 'synthetic-embedding' };
const deployments = { defaultCompletion: 'cu-completion', alternateCompletion: 'cu-alternate', embedding: 'cu-embedding' };
const owned = {
  'synthetic-completion': 'cu-completion',
  'synthetic-alternate': 'cu-alternate',
  'synthetic-embedding': 'cu-embedding',
  'prebuilt-analyzer-completion': 'cu-completion',
  'prebuilt-analyzer-completion-mini': 'cu-completion',
  'prebuilt-analyzer-embedding': 'cu-embedding',
};
const environment = {
  INFRA_CONFIGURE_CONTENT_UNDERSTANDING_DEFAULTS: 'true',
  AZURE_ENV_NAME: 'synthetic-env', DEPLOYMENT_STAGE: 'dev',
  AZURE_SUBSCRIPTION_ID: subscription, AZURE_RESOURCE_GROUP: group,
};
function root(name = 'synthetic-env-1793966400', timestamp = '2026-11-06T12:00:00Z', stage = 'dev') {
  const values = {
    deploymentTarget: {
      environment: stage, subscriptionId: subscription, resourceGroupName: group,
      requestedSubscriptionId: subscription, requestedResourceGroupName: group,
    },
    foundryResourceId: accountId, foundryEndpoint: 'https://synthetic-foundry.services.ai.azure.com/',
    contentUnderstandingModels: models, contentUnderstandingModelDeployments: deployments,
  };
  return {
    id: `${prefix}/providers/Microsoft.Resources/deployments/${name}`, name,
    properties: {
      provisioningState: 'Succeeded', timestamp,
      outputs: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }])),
    },
  };
}
function liveModels() {
  return Object.keys(models).map((key) => ({
    id: `${accountId}/deployments/${deployments[key]}`, name: deployments[key],
    properties: { model: { name: models[key] }, provisioningState: 'Succeeded' },
  }));
}
function fixture(overrides = {}) {
  const calls = [];
  const data = { roots: [root()], live: liveModels(), ...overrides };
  const execute = (command, args) => {
    calls.push({ command, args });
    let value = {};
    if (args.slice(0, 3).join(' ') === 'deployment group list') value = data.roots;
    if (args.slice(0, 3).join(' ') === 'deployment group show') value = data.roots.find((item) => item.name === args[args.indexOf('--name') + 1]);
    if (args.slice(0, 4).join(' ') === 'cognitiveservices account deployment list') value = data.live;
    return { status: 0, stdout: JSON.stringify(value) };
  };
  return { calls, data, execute, environment: { ...environment }, lookup: async () => [{ address: '10.12.0.5' }], log() {} };
}

test('disabled and unset hooks skip all dependencies, DNS and Azure calls', async () => {
  for (const enabled of [undefined, 'false']) {
    const messages = [];
    await configure({
      environment: { INFRA_CONFIGURE_CONTENT_UNDERSTANDING_DEFAULTS: enabled },
      execute() { assert.fail('disabled hook invoked a dependency'); },
      lookup() { assert.fail('disabled hook resolved DNS'); }, log: (message) => messages.push(message),
    });
    assert.match(messages[0], /skipped.*No Azure requests/);
  }
});
test('enabled hook requires exact explicit inputs before dependency calls', async () => {
  for (const name of Object.keys(environment)) {
    const f = fixture();
    f.environment[name] = name === 'INFRA_CONFIGURE_CONTENT_UNDERSTANDING_DEFAULTS' ? 'TRUE' : '';
    await assert.rejects(configure(f), new RegExp(name));
    assert.equal(f.calls.length, 0);
  }
  const f = fixture();
  f.environment.AZURE_ENV_NAME = ' synthetic-env ';
  await assert.rejects(configure(f), /AZURE_ENV_NAME/);
});
test('dependency failures are safe and precede all management and mutation calls', async () => {
  for (const dependency of ['pwsh', 'az']) {
    const f = fixture();
    const execute = f.execute;
    f.execute = (command, args) => command === dependency
      ? { status: 1, stderr: 'SECRET-SYNTHETIC-MUST-NOT-PRINT' } : execute(command, args);
    await assert.rejects(configure(f), (error) => {
      assert.match(error.message, /dependency check/);
      assert.doesNotMatch(error.message, /SECRET-SYNTHETIC/);
      return true;
    });
    assert.ok(!f.calls.some((call) => call.args.includes('-Apply')));
  }
});
test('latest successful matching root supplies exact payload and explicit target selectors', async () => {
  const f = fixture({ roots: [
    root('synthetic-env-1793880000', '2026-11-05T12:00:00Z'),
    root('different-env-1794052800', '2026-11-07T12:00:00Z'),
    root('synthetic-env-other-1794052800', '2026-11-07T12:00:00Z'),
    root('synthetic-env-1794052800', '2026-11-07T12:00:00Z', 'prd'),
    root(),
    { ...root('synthetic-env-1794139200', '2026-11-08T12:00:00Z'), properties: { provisioningState: 'Failed' } },
  ] });
  await configure(f);
  const shows = f.calls.filter((call) => call.args[2] === 'show');
  assert.deepEqual(shows.map((call) => call.args[call.args.indexOf('--name') + 1]),
    ['synthetic-env-1794052800', 'synthetic-env-1793966400']);
  for (const call of f.calls.filter((call) => call.command === 'az' && call.args[0] !== 'version')) {
    assert.equal(call.args[call.args.indexOf('--subscription') + 1], subscription);
    assert.equal(call.args[call.args.indexOf('--resource-group') + 1], group);
  }
  const apply = f.calls.at(-1);
  assert.equal(apply.command, 'pwsh');
  assert.ok(apply.args.includes('-Apply') && apply.args.includes('-Confirm:$false'));
  for (const [key, parameter] of [['defaultCompletion', 'DefaultCompletion'], ['alternateCompletion', 'AlternateCompletion'], ['embedding', 'Embedding']]) {
    assert.equal(apply.args[apply.args.indexOf(`-${parameter}ModelName`) + 1], models[key]);
    assert.equal(apply.args[apply.args.indexOf(`-${parameter}DeploymentName`) + 1], deployments[key]);
  }
  assert.ok(!f.calls.some((call) => call.command === 'azd'));
});
test('missing, malformed and foreign root/model outputs fail closed without an older fallback', async () => {
  const mutations = [
    (f) => { f.data.roots = []; },
    (f) => { f.data.roots[0].id = f.data.roots[0].id.replace(group, 'rg-foreign'); },
    (f) => { f.data.roots[0].properties.timestamp = 'invalid'; },
    (f) => { f.data.roots[0].tags = { 'azd-env-name': 'foreign' }; },
    (f) => { delete f.data.roots[0].properties.outputs.deploymentTarget; },
    (f) => { f.data.roots[0].properties.outputs.deploymentTarget.value.subscriptionId = 'foreign'; },
    (f) => { f.data.roots[0].properties.outputs.deploymentTarget.value.resourceGroupName = 'rg-foreign'; },
    (f) => { delete f.data.roots[0].properties.outputs.contentUnderstandingModels; },
    (f) => { f.data.roots[0].properties.outputs.contentUnderstandingModelDeployments.value = {}; },
    (f) => { f.data.roots[0].properties.outputs.foundryResourceId.value = accountId.replace(group, 'rg-foreign'); },
    (f) => { f.data.roots[0].properties.outputs.foundryEndpoint.value = 'https://foreign.services.ai.azure.com/'; },
    (f) => { f.data.roots[0].properties.outputs.foundryEndpoint.value = 'https://synthetic-foundry.services.ai.azure.com/?secret=synthetic'; },
    (f) => { f.data.live[0].id = f.data.live[0].id.replace(group, 'rg-foreign'); },
    (f) => { f.data.live[0].properties.model.name = 'silently-switched-model'; },
    (f) => { f.data.live[0].properties.provisioningState = 'Creating'; },
  ];
  for (const mutate of mutations) {
    const f = fixture();
    // Fixtures must not share mutable model outputs between test cases.
    f.data.roots = structuredClone(f.data.roots);
    mutate(f);
    await assert.rejects(configure(f));
    assert.ok(!f.calls.some((call) => call.args.includes('-Apply')));
  }
});
test('malformed management JSON and foreign show responses are rejected', async () => {
  for (const response of ['not json', JSON.stringify({ id: 'foreign' })]) {
    const f = fixture();
    const execute = f.execute;
    f.execute = (command, args) => args[2] === 'show' ? { status: 0, stdout: response } : execute(command, args);
    await assert.rejects(configure(f), /malformed|foreign/);
  }
});
test('DNS errors, public addresses and mixed answers prevent apply', async () => {
  for (const lookup of [
    async () => { throw new Error('synthetic DNS failure'); },
    async () => [], async () => [{ address: '20.1.2.3' }],
    async () => [{ address: '10.1.2.3' }, { address: '20.1.2.3' }],
    async () => [{ address: '127.0.0.1' }], async () => [{ address: '::1' }],
  ]) {
    const f = fixture();
    f.lookup = lookup;
    await assert.rejects(configure(f), /private|DNS/);
    assert.ok(!f.calls.some((call) => call.args.includes('-Apply')));
  }
  assert.equal(privateAddress('172.16.1.2'), true);
  assert.equal(privateAddress('192.168.1.2'), true);
  assert.equal(privateAddress('fd00::5'), true);
  assert.equal(privateAddress('172.32.1.2'), false);
});

const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { stdio: 'ignore' }).status === 0;
function fakeCli(t, overrides = {}) {
  // Scratch fixtures stay under the repository, never in an OS temporary directory.
  const directory = fs.mkdtempSync(path.join(__dirname, '.cu-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const scenario = path.join(directory, 'scenario.json');
  const calls = path.join(directory, 'calls.jsonl');
  const state = path.join(directory, 'state.json');
  fs.writeFileSync(scenario, JSON.stringify({ roots: [root()], live: liveModels(), initial: { unrelated: 'leave-this-alone' }, ...overrides }));
  const script = path.join(directory, 'fake-az.cjs');
  fs.writeFileSync(script, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const directory = __dirname;
const scenario = JSON.parse(fs.readFileSync(path.join(directory, 'scenario.json'), 'utf8'));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(directory, 'calls.jsonl'), JSON.stringify(args) + '\\n');
let value = {};
const first = args.slice(0, 3).join(' ');
if (first === 'deployment group list') value = scenario.roots;
else if (first === 'deployment group show') value = scenario.roots.find(item => item.name === args[args.indexOf('--name') + 1]);
else if (args.slice(0, 4).join(' ') === 'cognitiveservices account deployment list') value = scenario.live;
else if (args[0] === 'rest') {
  const method = args[args.indexOf('--method') + 1];
  const requests = fs.readFileSync(path.join(directory, 'calls.jsonl'), 'utf8').trim().split('\\n').map(JSON.parse).filter(call => call[0] === 'rest');
  if (scenario.fail && (!scenario.failAttempts || requests.length <= scenario.failAttempts)) { console.error(scenario.fail); process.exit(1); }
  if (scenario.malformed && method === 'get') { console.log('malformed'); process.exit(0); }
  const file = path.join(directory, 'state.json');
  let mapping = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : scenario.initial;
  if (method === 'patch') {
    const body = args[args.indexOf('--body') + 1];
    mapping = JSON.parse(body.startsWith('@') ? fs.readFileSync(body.slice(1), 'utf8') : body).modelDeployments;
    fs.writeFileSync(file, JSON.stringify(mapping));
  }
  value = { modelDeployments: scenario.readbackMismatch && fs.existsSync(file) && method === 'get' ? {} : mapping };
}
console.log(JSON.stringify(value));
`, { mode: 0o755 });
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(directory, 'az.cmd'), `@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    fs.copyFileSync(script, path.join(directory, 'az'));
    fs.chmodSync(path.join(directory, 'az'), 0o755);
  }
  const preload = path.join(directory, 'private-dns.cjs');
  fs.writeFileSync(preload, "require('node:dns').promises.lookup = async () => [{ address: '10.1.2.3', family: 4 }];");
  const processEnvironment = {
    PATH: `${directory}${path.delimiter}${process.env.PATH}`,
    HOME: directory, USERPROFILE: directory, XDG_CONFIG_HOME: directory,
    ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
  };
  return {
    directory, scenario, state, preload, environment: processEnvironment,
    calls: () => fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [],
  };
}
function helper(t, overrides = {}, apply = true, secondRun = false) {
  const f = secondRun || fakeCli(t, overrides);
  const args = ['-NoProfile', '-NonInteractive', '-File', path.join(__dirname, 'Set-ContentUnderstandingDefault.ps1'),
    '-Endpoint', 'https://synthetic-foundry.services.ai.azure.com/', '-SubscriptionId', subscription];
  for (const [key, parameter] of [['defaultCompletion', 'DefaultCompletion'], ['alternateCompletion', 'AlternateCompletion'], ['embedding', 'Embedding']]) {
    args.push(`-${parameter}ModelName`, models[key], `-${parameter}DeploymentName`, deployments[key]);
  }
  if (apply) args.push('-Apply', '-Confirm:$false');
  let command = args;
  if (overrides.fastRetries) {
    const invocation = args.slice(args.indexOf('-File') + 1)
      .map((arg) => arg.startsWith('-') ? arg : `'${arg.replaceAll("'", "''")}'`).join(' ');
    command = ['-NoProfile', '-NonInteractive', '-Command',
      `function Start-Sleep { param($Seconds) }; & ${invocation}`];
  }
  const result = spawnSync('pwsh', command, { cwd: f.directory, env: f.environment, encoding: 'utf8', timeout: 90000 });
  assert.ifError(result.error);
  return { ...f, result, output: result.stdout + result.stderr };
}
const pwshOptions = { skip: !hasPwsh && 'PowerShell 7 is unavailable' };
test('PowerShell helper preview has no CLI requests and retains deployed payload', pwshOptions, (t) => {
  const f = helper(t, {}, false);
  assert.equal(f.result.status, 0, f.output);
  assert.match(f.output, /Preview only/);
  assert.deepEqual(f.calls(), []);
  assert.deepEqual(JSON.parse(f.result.stdout.trim().split('\n').at(-1)).modelDeployments, owned);
});
test('PowerShell helper no-op uses only GET without PATCH', pwshOptions, (t) => {
  const f = helper(t, { initial: { ...owned, unrelated: 'leave-this-alone' } });
  assert.equal(f.result.status, 0, f.output);
  assert.match(f.output, /already match/);
  assert.deepEqual(f.calls().map((args) => args[args.indexOf('--method') + 1]), ['get']);
});
test('PowerShell helper applies, preserves unrelated entries, reads back and reruns idempotently', pwshOptions, (t) => {
  const f = helper(t);
  assert.equal(f.result.status, 0, f.output);
  assert.match(f.output, /applied and verified/);
  assert.ok(!fs.readdirSync(f.directory).some((name) => name.startsWith('.cu-defaults-')));
  const calls = f.calls();
  assert.deepEqual(calls.map((args) => args[args.indexOf('--method') + 1]), ['get', 'patch', 'get']);
  assert.deepEqual(JSON.parse(fs.readFileSync(f.state, 'utf8')), { ...owned, unrelated: 'leave-this-alone' });
  for (const args of calls) {
    assert.equal(args[args.indexOf('--resource') + 1], 'https://cognitiveservices.azure.com/');
    assert.equal(args[args.indexOf('--subscription') + 1], subscription);
    assert.match(args[args.indexOf('--url') + 1], /api-version=2026-06-01-preview$/);
  }
  const rerun = helper(t, {}, true, f);
  assert.equal(rerun.result.status, 0, rerun.output);
  assert.match(rerun.output, /already match/);
  assert.equal(rerun.calls().filter((args) => args.includes('patch')).length, 1);
});
test('PowerShell helper rejects forbidden, unsupported API/model and malformed responses safely without PATCH', pwshOptions, (t) => {
  for (const overrides of [
    { fail: 'ERROR: Forbidden (403) SYNTHETIC-SECRET' },
    { fail: 'ERROR: HTTP 400 unsupported API/model SYNTHETIC-SECRET' },
    { malformed: true }, { initial: [] }, { initial: { unrelated: {} } },
  ]) {
    const f = helper(t, overrides);
    assert.notEqual(f.result.status, 0, f.output);
    assert.doesNotMatch(f.output, /SYNTHETIC-SECRET/);
    assert.equal(f.calls().length, 1);
    assert.ok(!f.calls().some((args) => args.includes('patch')));
  }
});
test('PowerShell helper bounds transient readiness failures and verifies readback failures', pwshOptions, (t) => {
  const ready = helper(t, { fail: 'ERROR: HTTP 503 SYNTHETIC-SECRET', failAttempts: 2, fastRetries: true });
  assert.equal(ready.result.status, 0, ready.output);
  assert.match(ready.output, /applied and verified/);
  assert.equal(ready.calls().length, 5);
  const exhausted = helper(t, { fail: 'ERROR: HTTP 429 SYNTHETIC-SECRET', fastRetries: true });
  assert.notEqual(exhausted.result.status, 0, exhausted.output);
  assert.match(exhausted.output, /HTTP 429/);
  assert.doesNotMatch(exhausted.output, /SYNTHETIC-SECRET/);
  assert.equal(exhausted.calls().length, 5);
  const mismatch = helper(t, { readbackMismatch: true, fastRetries: true });
  assert.notEqual(mismatch.result.status, 0, mismatch.output);
  assert.match(mismatch.output, /CU_DEFAULTS_READBACK_MISMATCH/);
  assert.equal(mismatch.calls().length, 7);
  assert.equal(mismatch.calls().filter((args) => args.includes('patch')).length, 1);
});
test('enabled Node entrypoint uses only fake CLI and actual PowerShell, propagating safe postprovision failures', pwshOptions, (t) => {
  for (const fail of [undefined, 'ERROR: Forbidden (403) SYNTHETIC-SECRET']) {
    const f = fakeCli(t, { fail });
    const result = spawnSync(process.execPath, ['--require', f.preload, path.join(__dirname, 'configure-content-understanding.cjs')],
      { env: { ...f.environment, ...environment }, encoding: 'utf8', timeout: 90000 });
    assert.ifError(result.error);
    const text = result.stdout + result.stderr;
    assert.equal(result.status, fail ? 1 : 0, text);
    assert.doesNotMatch(text, /SYNTHETIC-SECRET/);
    if (fail) assert.match(text, /postprovision.*Rerun.*idempotent.*not rolled back/);
    else assert.match(text, /configured successfully/);
    assert.ok(f.calls().some((args) => args[0] === 'rest'));
  }
});
test('disabled Node entrypoint succeeds with no PowerShell or az on PATH', (t) => {
  const f = fakeCli(t);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'configure-content-understanding.cjs')],
    { env: { PATH: f.directory, INFRA_CONFIGURE_CONTENT_UNDERSTANDING_DEFAULTS: 'false' }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /skipped/);
  assert.deepEqual(f.calls(), []);
});
