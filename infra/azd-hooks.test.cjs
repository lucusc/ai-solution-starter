const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { listAzdInputs } = require('./validate-azd-environment.cjs');

const repositoryRoot = path.resolve(__dirname, '..');
const hasAzd = spawnSync('azd', ['version']).status === 0;
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', 'exit 0']).status === 0;

function runHook(t, platform, hook, invalid = false, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'azd-hooks-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'infra'));
  for (const file of [
    'azure.yaml',
    'infra/main.parameters.json',
    'infra/validate-parameters.cjs',
    'infra/validate-azd-environment.cjs',
    'infra/configure-content-understanding.cjs',
    'infra/Set-ContentUnderstandingDefault.ps1',
  ]) {
    fs.copyFileSync(path.join(repositoryRoot, file), path.join(root, file));
  }
  const environment = Object.fromEntries(
    listAzdInputs().filter((input) => input.required)
      .map((input) => [input.variable, 'synthetic-value']),
  );
  Object.assign(environment, {
    AZURE_ENV_NAME: 'dev',
    DEPLOYMENT_STAGE: 'dev',
    AZURE_SUBSCRIPTION_ID: '11111111-1111-4111-8111-111111111111',
    AZURE_TENANT_ID: '22222222-2222-4222-8222-222222222222',
    AZURE_RESOURCE_GROUP: 'rg-synthetic-hooks-test',
    AZURE_LOCATION: 'canadacentral',
    INFRA_SQL_ADMIN_OBJECT_ID: '33333333-3333-4333-8333-333333333333',
  });
  if (invalid) {
    environment.INFRA_SQL_ADMIN_OBJECT_ID = '';
  }
  Object.assign(environment, overrides);
  const environmentDir = path.join(root, '.azure', 'dev');
  fs.mkdirSync(environmentDir, { recursive: true });
  fs.writeFileSync(path.join(environmentDir, '.env'),
    Object.entries(environment).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join('\n'));
  // Do not inherit operator-owned infrastructure inputs into synthetic tests.
  const processEnvironment = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      !name.startsWith('AZURE_') && !name.startsWith('INFRA_') && name !== 'DEPLOYMENT_STAGE'),
  );
  const result = spawnSync('azd', [
    'hooks', 'run', hook, '--platform', platform, '--environment', 'dev', '--no-prompt',
  ], {
    cwd: root,
    env: { ...processEnvironment, AZD_SKIP_UPDATE_CHECK: 'true' },
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}

for (const platform of ['posix', 'windows']) {
  const skip = !hasAzd ? 'azd is unavailable'
    : platform === 'windows' && !hasPwsh ? 'PowerShell is unavailable'
      : platform === 'posix' && process.platform === 'win32' ? 'POSIX shell is unavailable' : false;
  for (const hook of ['preup', 'preprovision']) {
    test(`${platform} ${hook} accepts valid infrastructure inputs`, { skip }, (t) => {
      const result = runHook(t, platform, hook);
      assert.equal(result.status, 0, result.output);
      assert.match(result.output, /Validated azd infrastructure environment/);
    });
    test(`${platform} ${hook} propagates validation failure`, { skip }, (t) => {
      const result = runHook(t, platform, hook, true);
      assert.notEqual(result.status, 0, result.output);
      assert.match(result.output, /Required non-empty environment variable is missing: INFRA_SQL_ADMIN_OBJECT_ID/);
    });
  }
  for (const [hook, message] of [
    ['predeploy', 'Application content deployment is not supported'],
    ['predown', 'Infrastructure teardown is not permitted'],
    ['preinfradelete', 'Infrastructure teardown is not permitted'],
  ]) {
    test(`${platform} ${hook} blocks unsupported operations`, { skip }, (t) => {
      const result = runHook(t, platform, hook);
      assert.notEqual(result.status, 0, result.output);
      assert.ok(result.output.includes(message), result.output);
    });
  }
  for (const value of ['true', 'false']) {
    test(`${platform} preprovision accepts assignRole=${value}`, { skip }, (t) => {
      const result = runHook(t, platform, 'preprovision', false, { INFRA_ASSIGN_ROLE: value });
      assert.equal(result.status, 0, result.output);
    });
  }
  test(`${platform} preprovision rejects a non-boolean assignRole`, { skip }, (t) => {
    const result = runHook(t, platform, 'preprovision', false, { INFRA_ASSIGN_ROLE: '1' });
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /Environment variable must be a boolean: INFRA_ASSIGN_ROLE/);
  });
  test(`${platform} preprovision rejects an upload container that contains workflow instructions`, { skip }, (t) => {
    const result = runHook(t, platform, 'preprovision', false, {
      INFRA_INVOICE_CONTAINER_NAMES: '["instructions","invoices"]',
    });
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /The upload container \(first invoiceContainerNames entry\) must not be instructions/);
  });
  test(`${platform} postprovision does no Azure work when CU defaults are disabled`, { skip }, (t) => {
    const result = runHook(t, platform, 'postprovision', false, {
      INFRA_CONFIGURE_CONTENT_UNDERSTANDING_DEFAULTS: 'false',
    });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /disabled|skipped/i);
  });
}
