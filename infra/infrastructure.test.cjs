const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { before, test } = require('node:test');

let template;

before(() => {
  const result = spawnSync('az', [
    'bicep', 'build', '--file', './infra/main.bicep', '--no-restore', '--stdout',
  ], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: 120000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  template = JSON.parse(result.stdout);
});

function moduleDeployment(prefix) {
  const matches = Object.values(template.resources)
    .filter((resource) => resource.name.startsWith(`[format('${prefix}-{0}'`));
  assert.equal(matches.length, 1, `Expected one ${prefix} module`);
  return matches[0];
}

function onlyResource(deployment, type) {
  const resources = Object.values(deployment.properties.template.resources);
  assert.equal(resources.length, 1);
  assert.equal(resources[0].type, type);
  return resources[0];
}

function resourceOfType(deployment, type) {
  const resources = Object.values(deployment.properties.template.resources)
    .filter((resource) => resource.type === type && !resource.existing);
  assert.equal(resources.length, 1, `Expected one ${type}`);
  return resources[0];
}

test('hosting modules create Linux web and Windows workflow plans, not Search roles', () => {
  for (const [prefix, kind, reserved] of [
    ['web-plan', 'linux', true],
    ['logic-plan', 'workflowapp', false],
  ]) {
    const deployment = moduleDeployment(prefix);
    const plan = onlyResource(deployment, 'Microsoft.Web/serverfarms');
    assert.equal(deployment.properties.parameters.kind.value, kind);
    assert.equal(deployment.properties.parameters.reserved.value, reserved);
    assert.equal(plan.kind, "[parameters('kind')]");
    assert.equal(plan.properties.reserved, "[parameters('reserved')]");
    assert.ok(deployment.properties.template.outputs.planResourceId);
  }
});

test('Document Intelligence and OpenAI modules create separate private Entra-only accounts', () => {
  for (const [prefix, kind] of [
    ['document-intelligence', 'FormRecognizer'],
    ['openai', 'OpenAI'],
  ]) {
    const deployment = moduleDeployment(prefix);
    const account = onlyResource(deployment, 'Microsoft.CognitiveServices/accounts');
    assert.equal(account.kind, kind);
    assert.equal(account.identity.type, 'SystemAssigned');
    assert.equal(account.properties.publicNetworkAccess, 'Disabled');
    assert.equal(account.properties.disableLocalAuth, true);
    assert.equal(account.properties.networkAcls.defaultAction, 'Deny');
    if (kind === 'FormRecognizer') {
      assert.equal(Object.hasOwn(account.properties.networkAcls, 'bypass'), false);
    } else {
      assert.equal(account.properties.networkAcls.bypass, 'None');
    }
    assert.deepEqual(account.properties.networkAcls.ipRules, []);
    assert.deepEqual(account.properties.networkAcls.virtualNetworkRules, []);
    assert.ok(deployment.properties.template.outputs.resourceId);
    assert.ok(deployment.properties.template.outputs.endpoint);
  }
});

test('Foundry uses the restricted vendored wrapper rather than the legacy module', () => {
  const deployment = moduleDeployment('foundry');
  const wrapper = onlyResource(deployment, 'Microsoft.Resources/deployments');
  const parameters = wrapper.properties.parameters;
  assert.equal(parameters.enableTelemetry.value, false);
  assert.equal(parameters.includeAssociatedResources.value, false);
  assert.deepEqual(parameters.aiModelDeployments.value, []);
  const configuration = parameters.aiFoundryConfiguration.value;
  assert.equal(configuration.disableLocalAuth, true);
  assert.equal(configuration.allowProjectManagement, true);
  assert.equal(configuration.createCapabilityHosts, false);
  for (const output of ['resourceId', 'projectResourceId', 'endpoint', 'projectEndpoint']) {
    assert.ok(deployment.properties.template.outputs[output], `Missing ${output}`);
  }
});

test('assignRole gates Key Vault RBAC and returns no assignment ID when disabled', () => {
  assert.equal(template.parameters.assignRole.type, 'bool');
  assert.equal(template.parameters.assignRole.defaultValue, true);
  const deployment = moduleDeployment('key-vault-access');
  assert.equal(deployment.properties.parameters.assignRole.value, "[parameters('assignRole')]");
  const assignment = onlyResource(deployment, 'Microsoft.Authorization/roleAssignments');
  assert.equal(assignment.condition, "[parameters('assignRole')]");
  const output = deployment.properties.template.outputs.roleAssignmentId.value;
  assert.ok(output.startsWith("[if(parameters('assignRole'), "));
  assert.ok(output.endsWith(", '')]"));
});

test('all approved application grants honor assignRole and use resource-level scopes', () => {
  for (const [prefix, scopeType] of [
    ['invoice-storage-access', 'Microsoft.Storage/storageAccounts'],
    ['runtime-storage-access', 'Microsoft.Storage/storageAccounts'],
    ['foundry-access', 'Microsoft.CognitiveServices/accounts'],
    ['openai-access', 'Microsoft.CognitiveServices/accounts'],
    ['document-intelligence-access', 'Microsoft.CognitiveServices/accounts'],
  ]) {
    const deployment = moduleDeployment(prefix);
    assert.equal(deployment.properties.parameters.assignRole.value, "[parameters('assignRole')]");
    const assignment = resourceOfType(deployment, 'Microsoft.Authorization/roleAssignments');
    assert.equal(assignment.condition, "[parameters('assignRole')]");
    assert.ok(assignment.scope.startsWith(`[resourceId('${scopeType}', `));
    assert.ok(assignment.name.startsWith('[guid('));
    assert.equal(assignment.properties.principalType, 'ServicePrincipal');
  }
});

test('invoice grants separate web writes from Logic App system-identity reads', () => {
  const deployment = moduleDeployment('invoice-storage-access');
  assert.equal(deployment.properties.parameters.storageName.value, "[variables('resourceNames').invoiceStorage]");
  const assignments = deployment.properties.parameters.assignments.value;
  assert.equal(assignments.length, 2);
  assert.match(assignments[0].principalId, /format\('web-app-\{0\}'/);
  assert.equal(assignments[0].roleDefinitionId, 'ba92f5b4-2d11-453d-a403-e96b0029c9fe');
  assert.match(assignments[1].principalId, /format\('logic-app-\{0\}'/);
  assert.equal(assignments[1].roleDefinitionId, '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1');
});

test('workflow identity owns only the documented host-storage roles on runtime storage', () => {
  const deployment = moduleDeployment('runtime-storage-access');
  assert.equal(deployment.properties.parameters.storageName.value, "[variables('resourceNames').runtimeStorage]");
  const loop = deployment.properties.parameters.assignments.copy[0];
  assert.match(loop.input, /Microsoft\.ManagedIdentity\/userAssignedIdentities/);
  const roleIds = [...loop.count.matchAll(/'[0-9a-f-]{36}'/g)].map(([id]) => id.slice(1, -1));
  assert.deepEqual(roleIds.sort(), [
    '17d1049b-9a84-46fb-8f53-869881c3d3ab',
    'b7e6dc6d-f1e8-4753-8033-0f276bb0955b',
    '974c5e8b-45b9-4653-ba55-5f855dd0fb88',
    '0a9a7e1f-b9d0-4cc4-a60d-0319b160aaa3',
  ].sort());
  assert.ok(deployment.dependsOn.some((id) => id.includes("format('runtime-storage-{0}'")));
  assert.ok(moduleDeployment('logic-app').dependsOn
    .some((id) => id.includes("format('runtime-storage-access-{0}'")));
});

test('AI grants authorize the workflow identity for inference without granting account management', () => {
  for (const [prefix, account, role] of [
    ['foundry-access', 'foundry', '5e0bd9bd-7b93-4f28-af87-19fc36ad61bd'],
    ['openai-access', 'openAi', '5e0bd9bd-7b93-4f28-af87-19fc36ad61bd'],
    ['document-intelligence-access', 'documentIntelligence', 'a97b65f3-24c7-4388-baec-2e87135dc908'],
  ]) {
    const parameters = moduleDeployment(prefix).properties.parameters;
    assert.equal(parameters.accountName.value, `[variables('resourceNames').${account}]`);
    assert.match(parameters.principalId.value, /Microsoft\.ManagedIdentity\/userAssignedIdentities/);
    assert.equal(parameters.roleDefinitionId.value, role);
  }
});

test('Logic App attaches its workflow identity and configures keyless host and service connections', () => {
  const deployment = moduleDeployment('logic-app');
  const site = resourceOfType(deployment, 'Microsoft.Web/sites');
  assert.equal(site.identity.type, 'SystemAssigned, UserAssigned');
  assert.deepEqual(Object.keys(site.identity.userAssignedIdentities),
    ["[format('{0}', parameters('workflowsIdentityResourceId'))]"]);
  const settings = deployment.properties.parameters.appSettings.value;
  assert.equal(settings.AzureWebJobsStorage__credential, 'managedIdentity');
  assert.equal(settings.AzureWebJobsStorage__managedIdentityResourceId, settings.WORKFLOWS_IDENTITY_RESOURCE_ID);
  assert.equal(settings.WORKFLOWS_IDENTITY_RESOURCE_ID,
    deployment.properties.parameters.workflowsIdentityResourceId.value);
  for (const [setting, endpoint] of [
    ['AzureWebJobsStorage__blobServiceUri', 'blobEndpoint'],
    ['AzureWebJobsStorage__queueServiceUri', 'queueEndpoint'],
    ['AzureWebJobsStorage__tableServiceUri', 'tableEndpoint'],
  ]) {
    assert.match(settings[setting], new RegExp(`outputs\\.${endpoint}\\.value`));
  }
  for (const name of ['AzureWebJobsStorage', 'WEBSITE_CONTENTAZUREFILECONNECTIONSTRING', 'AZURE_CLIENT_SECRET']) {
    assert.equal(Object.hasOwn(settings, name), false);
  }
  assert.equal(site.properties.siteConfig.functionsRuntimeScaleMonitoringEnabled, true);
  assert.equal(settings.FUNCTIONS_WORKER_RUNTIME, 'dotnet');
  assert.equal(settings.APP_KIND, 'workflowApp');
  assert.match(settings.AZURE_FOUNDRY_INFERENCE_ENDPOINT, /outputs\.inferenceEndpoint\.value/);
  assert.equal(settings.AZURE_FOUNDRY_DEPLOYMENT_NAME, 'cu-gpt-5-6-luna');
  assert.equal(settings['Workflows.invoice-extractor-api-daily-report.FlowState'], 'Disabled');
  assert.equal(settings['Workflows.invoice-extractor-ocr.FlowState'], 'Disabled');
  assert.ok(template.outputs.deferredReadinessRequirements.value
    .includes('Workflow Service Plan content-share authentication without storage keys'));
});

test('apps use the same upload container and private VNet routing without changing hosting or DNS ownership', () => {
  const web = moduleDeployment('web-app');
  const logic = moduleDeployment('logic-app');
  const webSettings = web.properties.parameters.appSettings.value;
  const logicSettings = logic.properties.parameters.appSettings.value;
  assert.equal(webSettings.AZURE_STORAGE_CONTAINER, logicSettings.AZURE_STORAGE_INPUT_CONTAINER);
  assert.equal(webSettings.AZURE_STORAGE_ENDPOINT, logicSettings.AZURE_STORAGE_ENDPOINT);
  assert.equal(webSettings.RUNNING_IN_PRODUCTION, 'true');
  assert.equal(logicSettings.AZURE_STORAGE_INSTRUCTIONS_CONTAINER, 'instructions');
  assert.match(moduleDeployment('invoice-storage').properties.parameters.containerNames.value, /union\(.*'instructions'/);
  for (const deployment of [web, logic]) {
    const site = resourceOfType(deployment, 'Microsoft.Web/sites');
    assert.equal(site.properties.publicNetworkAccess, 'Disabled');
    assert.equal(site.properties.vnetRouteAllEnabled, true);
    const settingsCopy = site.properties.siteConfig.copy.find((entry) => entry.name === 'appSettings');
    assert.deepEqual(settingsCopy.input, {
      name: "[items(parameters('appSettings'))[copyIndex('appSettings')].key]",
      value: "[items(parameters('appSettings'))[copyIndex('appSettings')].value]",
    });
    const integration = resourceOfType(deployment, 'Microsoft.Web/sites/networkConfig');
    assert.equal(integration.properties.subnetResourceId, "[parameters('integrationSubnetId')]");
  }
  assert.equal(resourceOfType(logic, 'Microsoft.Web/sites').properties.vnetContentShareEnabled, true);
  assert.equal(resourceOfType(web, 'Microsoft.Web/sites').properties.siteConfig.linuxFxVersion,
    "[parameters('nodeRuntimeStack')]");
  const endpoints = moduleDeployment('private-endpoints');
  assert.equal(endpoints.properties.parameters.targets.value.length, 13);
  assert.equal(resourceOfType(endpoints, 'Microsoft.Network/privateEndpoints').properties.privateDnsZoneGroups, undefined);
});
