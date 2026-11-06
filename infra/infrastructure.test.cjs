const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { before, test } = require('node:test');
const { validateParameters, requiredPrivateDnsZoneNames } = require('./validate-parameters.cjs');
const { validateAzdEnvironment } = require('./validate-azd-environment.cjs');
const { checkFoundryNetwork } = require('./check-foundry-network.cjs');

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

test('Document Intelligence remains private and standalone OpenAI is absent', () => {
  for (const [prefix, kind] of [
    ['document-intelligence', 'FormRecognizer'],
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
    assert.equal(Object.hasOwn(template.parameters, 'openAiName'), false);
    assert.equal(Object.hasOwn(template.outputs, 'openAiEndpoint'), false);
    assert.ok(!Object.values(template.resources).some((resource) => /format\('openai-/.test(resource.name)));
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
  assert.match(parameters.agentSubnetResourceId, /agentSubnetResourceId/);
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
    ['content-understanding-access', 'Microsoft.CognitiveServices/accounts'],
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
  assert.equal(assignments[0].principalId, "[reference('webApp').outputs.principalId.value]");
  assert.equal(assignments[0].roleDefinitionId, 'ba92f5b4-2d11-453d-a403-e96b0029c9fe');
  assert.equal(assignments[1].principalId, "[reference('logicApp').outputs.principalId.value]");
  assert.equal(assignments[1].roleDefinitionId, '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1');
});

test('workflow identity owns only the documented host-storage roles on runtime storage', () => {
  const deployment = moduleDeployment('runtime-storage-access');
  assert.equal(deployment.properties.parameters.storageName.value, "[variables('resourceNames').runtimeStorage]");
  const loop = deployment.properties.parameters.assignments.copy[0];
  assert.match(loop.input, /reference\('workflowsIdentity'\)\.principalId/);
  const roleIds = [...loop.count.matchAll(/'[0-9a-f-]{36}'/g)].map(([id]) => id.slice(1, -1));
  assert.deepEqual(roleIds.sort(), [
    '17d1049b-9a84-46fb-8f53-869881c3d3ab',
    'b7e6dc6d-f1e8-4753-8033-0f276bb0955b',
    '974c5e8b-45b9-4653-ba55-5f855dd0fb88',
    '0a9a7e1f-b9d0-4cc4-a60d-0319b160aaa3',
  ].sort());
  assert.ok(deployment.dependsOn.includes('runtimeStorage'));
  assert.ok(moduleDeployment('logic-app').dependsOn.includes('runtimeStorageAccess'));
});

test('AI grants authorize the workflow identity for inference without granting account management', () => {
  for (const [prefix, account, role] of [
    ['foundry-access', 'foundry', '5e0bd9bd-7b93-4f28-af87-19fc36ad61bd'],
    ['content-understanding-access', 'foundry', '379c52cb-64de-498c-8b5b-c6170d6c49d4'],
    ['document-intelligence-access', 'documentIntelligence', 'a97b65f3-24c7-4388-baec-2e87135dc908'],
  ]) {
    const parameters = moduleDeployment(prefix).properties.parameters;
    assert.equal(parameters.accountName.value, `[variables('resourceNames').${account}]`);
    assert.equal(parameters.principalId.value, "[reference('workflowsIdentity').principalId]");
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
  assert.equal(Object.hasOwn(settings, 'AZURE_OPENAI_ENDPOINT'), false);
  assert.equal(settings['Workflows.invoice-extractor-api-daily-report.FlowState'], 'Disabled');
  assert.equal(settings['Workflows.invoice-extractor-ocr.FlowState'], 'Disabled');
  assert.ok(template.outputs.deferredReadinessRequirements.value
    .includes('Workflow Service Plan content-share authentication without storage keys'));
});

test('apps preserve private routing and endpoint DNS configuration is explicit', () => {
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
  const targets = endpoints.properties.parameters.targets.value;
  assert.match(targets, /if\(parameters\('enableFoundryAgentServices'\)/);
  const zoneLists = [...targets.matchAll(/'dnsZoneNames', createArray\(([^)]*)\)/g)]
    .map((match) => [...match[1].matchAll(/'([^']+)'/g)].map((zone) => zone[1]));
  assert.equal(zoneLists.length, 15);
  const zoneGroup = resourceOfType(endpoints, 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups');
  assert.match(zoneGroup.condition, /not\(empty\(parameters\('privateDnsZoneIds'\)\)\)/);
  assert.match(zoneGroup.properties.copy[0].input.properties.privateDnsZoneId, /privateDnsZoneIds/);
  const foundryZones = zoneLists.find((zones) => zones.includes('privatelink.services.ai.azure.com'));
  assert.deepEqual(foundryZones, [
    'privatelink.cognitiveservices.azure.com', 'privatelink.openai.azure.com', 'privatelink.services.ai.azure.com',
  ]);
  const monitorZones = zoneLists.find((zones) => zones.includes('privatelink.monitor.azure.com'));
  assert.deepEqual(monitorZones, [
    'privatelink.monitor.azure.com', 'privatelink.oms.opinsights.azure.com',
    'privatelink.ods.opinsights.azure.com', 'privatelink.agentsvc.azure-automation.net',
    'privatelink.blob.core.windows.net',
  ]);
});

test('DNS creation owns VNet links only in create mode and does not duplicate zone names', () => {
  const dns = moduleDeployment('private-dns');
  assert.equal(dns.properties.parameters.createZones.value, "[equals(parameters('privateDnsMode'), 'create')]");
  assert.match(dns.properties.parameters.zoneNames.value, /union\(createArray\(\), flatten\(map/);
  const zones = resourceOfType(dns, 'Microsoft.Network/privateDnsZones');
  const links = resourceOfType(dns, 'Microsoft.Network/privateDnsZones/virtualNetworkLinks');
  assert.equal(zones.condition, "[parameters('createZones')]");
  assert.equal(links.condition, "[parameters('createZones')]");
  assert.equal(links.properties.registrationEnabled, false);
  assert.match(moduleDeployment('private-endpoints').properties.parameters.privateDnsZoneIds,
    /if\(equals\(parameters\('privateDnsMode'\), 'policy'\), createObject\('value', createObject\(\)\)/);
});

test('private agents inject a separate delegated subnet independently of DNS ownership', () => {
  const network = moduleDeployment('application-network');
  const vnet = resourceOfType(network, 'Microsoft.Network/virtualNetworks');
  assert.match(vnet.properties.subnets, /Microsoft\.App\/environments/);
  assert.match(vnet.properties.subnets, /enableFoundryAgentServices/);
  const foundry = moduleDeployment('foundry');
  assert.match(foundry.properties.parameters.agentSubnetResourceId.value, /outputs\.agentSubnetId/);
  const wrapper = onlyResource(foundry, 'Microsoft.Resources/deployments');
  const accountAvm = Object.values(wrapper.properties.template.resources)
    .find((resource) => resource.type === 'Microsoft.Resources/deployments' && resource.name.includes('module.account.'));
  assert.ok(accountAvm);
  const avmCall = onlyResource(accountAvm, 'Microsoft.Resources/deployments');
  assert.match(avmCall.properties.parameters.networkInjections, /not\(empty\(parameters\('agentSubnetResourceId'\)\)\)/);
  assert.doesNotMatch(avmCall.properties.parameters.networkInjections, /privateNetworkingEnabled/);
});

test('agent backing services are optional, private and never use API keys', () => {
  for (const [prefix, type, privateValue, authField] of [
    ['agent-search', 'Microsoft.Search/searchServices', 'disabled', 'disableLocalAuth'],
    ['agent-storage', 'Microsoft.Storage/storageAccounts', 'Disabled', 'allowSharedKeyAccess'],
    ['agent-cosmos', 'Microsoft.DocumentDB/databaseAccounts', 'Disabled', 'disableLocalAuth'],
  ]) {
    const deployment = moduleDeployment(prefix);
    assert.equal(deployment.condition, "[parameters('enableFoundryAgentServices')]");
    const resource = onlyResource(deployment, type);
    assert.equal(resource.condition, "[parameters('createResource')]");
    assert.equal(resource.properties.publicNetworkAccess, privateValue);
    assert.equal(resource.properties[authField], authField !== 'allowSharedKeyAccess');
    assert.match(deployment.properties.template.outputs.resourceId.value, /parameters\('existingResourceId'\)/);
  }
  const services = moduleDeployment('agent-services');
  assert.ok(services.dependsOn.includes('privateEndpoints'));
  assert.equal(services.condition, "[parameters('enableFoundryAgentServices')]");
  const resources = Object.values(services.properties.template.resources);
  assert.equal(resources.filter((resource) => resource.type === 'Microsoft.CognitiveServices/accounts/capabilityHosts').length, 0);
  const capability = resourceOfType(services, 'Microsoft.CognitiveServices/accounts/projects/capabilityHosts');
  assert.equal(capability.apiVersion, '2025-12-01');
  assert.deepEqual(Object.keys(capability.properties).sort(),
    ['storageConnections', 'threadStorageConnections', 'vectorStoreConnections'].sort());
  for (const deployment of resources.filter((resource) => resource.type === 'Microsoft.Resources/deployments')) {
    assert.equal(deployment.properties.parameters.assignRole.value, "[parameters('assignRole')]");
    for (const resource of Object.values(deployment.properties.template.resources)
      .filter((resource) => resource.type.includes('roleAssignments') || resource.type.includes('sqlRoleAssignments'))) {
      assert.equal(resource.condition, "[parameters('assignRole')]");
      if (resource.type.endsWith('/sqlRoleAssignments')) {
        assert.match(resource.properties.scope, /dbs\/enterprise_memory/);
        assert.doesNotMatch(resource.properties.scope, /colls/);
      }
    }
  }
});

function syntheticParameters(overrides = {}) {
  return { parameters: Object.fromEntries(Object.entries({
    environment: 'dev', targetSubscriptionId: '11111111-1111-4111-8111-111111111111',
    targetResourceGroupName: 'rg-synthetic-test', tenantId: '22222222-2222-4222-8222-222222222222',
    location: 'canadacentral', documentIntelligenceModelId: 'prebuilt-invoice',
    sqlAdminName: 'synthetic-admins', sqlAdminObjectId: '33333333-3333-4333-8333-333333333333',
    ...overrides,
  }).map(([name, value]) => [name, { value }])) };
}
function validateSynthetic(document) {
  return validateParameters(document, {
    environment: 'dev', subscription: document.parameters.targetSubscriptionId.value,
    resourceGroup: document.parameters.targetResourceGroupName.value,
  });
}
const syntheticVnet = '/subscriptions/11111111-1111-4111-8111-111111111111/resourceGroups/rg-network/providers/Microsoft.Network/virtualNetworks/vnet-synthetic';
const existingNetwork = {
  existingVirtualNetworkResourceId: syntheticVnet,
  webIntegrationSubnetId: `${syntheticVnet}/subnets/web`,
  logicIntegrationSubnetId: `${syntheticVnet}/subnets/logic`,
  privateEndpointSubnetId: `${syntheticVnet}/subnets/endpoints`,
  agentSubnetId: `${syntheticVnet}/subnets/agents`,
};

test('DNS modes accept supported topology combinations and reject missing or mismatched zones', () => {
  for (const mode of ['policy', 'create', 'existing']) {
    const zoneIds = Object.fromEntries(requiredPrivateDnsZoneNames({}).map((name) => [
      name, `/subscriptions/22222222-2222-4222-8222-222222222222/resourceGroups/rg-dns/providers/Microsoft.Network/privateDnsZones/${name}`,
    ]));
    const document = syntheticParameters({
      privateDnsMode: mode,
      ...(mode === 'existing' ? { ...existingNetwork, existingPrivateDnsZoneIds: zoneIds } : {}),
    });
    assert.doesNotThrow(() => validateSynthetic(document));
    if (mode === 'existing') {
      delete document.parameters.existingPrivateDnsZoneIds.value['privatelink.services.ai.azure.com'];
      assert.throws(() => validateSynthetic(document), /Missing existing private DNS zone/);
      document.parameters.existingPrivateDnsZoneIds.value['privatelink.services.ai.azure.com'] = zoneIds['privatelink.openai.azure.com'];
      assert.throws(() => validateSynthetic(document), /name\/resource ID is invalid/);
    }
  }
  assert.throws(() => validateSynthetic(syntheticParameters({ ...existingNetwork, privateDnsMode: 'create' })), /template-created VNet/);
  assert.throws(() => validateSynthetic(syntheticParameters({ privateDnsMode: 'public' })), /must be policy/);
  assert.throws(() => validateSynthetic(syntheticParameters({ existingPrivateDnsZoneIds: [] })), /must be an object/);
  assert.throws(() => validateSynthetic(syntheticParameters({ existingPrivateDnsZoneIds: { zone: 'id' } })), /only accepted/);
  const zones = Object.fromEntries(requiredPrivateDnsZoneNames({}).map((name) => [
    name, `/subscriptions/------------------------------------/resourceGroups/rg-dns/providers/Microsoft.Network/privateDnsZones/${name}`,
  ]));
  assert.throws(() => validateSynthetic(syntheticParameters({
    privateDnsMode: 'existing', existingPrivateDnsZoneIds: zones,
  })), /name\/resource ID is invalid/);
});

test('agent configuration handles all-created, all-existing, mixed and disabled resources', () => {
  assert.doesNotThrow(() => validateSynthetic(syntheticParameters()));
  const providerIds = {
    Search: 'Microsoft.Search/searchServices/search-synthetic',
    Storage: 'Microsoft.Storage/storageAccounts/stsyntheticagent',
    Cosmos: 'Microsoft.DocumentDB/databaseAccounts/cosmos-synthetic',
  };
  const existing = Object.fromEntries(Object.entries(providerIds).flatMap(([suffix, resource]) => [
    [`createFoundryAgent${suffix}`, false],
    [`existingFoundryAgent${suffix}ResourceId`, `/subscriptions/22222222-2222-4222-8222-222222222222/resourceGroups/rg-agent/providers/${resource}`],
  ]));
  assert.doesNotThrow(() => validateSynthetic(syntheticParameters(existing)));
  assert.throws(() => validateSynthetic(syntheticParameters({
    ...existing, foundryAgentSearchName: 'ignored-name',
  })), /only accepted for created resources/);
  assert.throws(() => validateSynthetic(syntheticParameters({
    ...existing, existingFoundryAgentSearchResourceId: existing.existingFoundryAgentSearchResourceId
      .replace('22222222-2222-4222-8222-222222222222', '------------------------------------'),
  })), /Invalid existing resource ID/);
  assert.doesNotThrow(() => validateSynthetic(syntheticParameters({
    createFoundryAgentSearch: false, existingFoundryAgentSearchResourceId: existing.existingFoundryAgentSearchResourceId,
  })));
  assert.doesNotThrow(() => validateSynthetic(syntheticParameters({ enableFoundryAgentServices: false })));
  assert.throws(() => validateSynthetic(syntheticParameters({ createFoundryAgentSearch: false })), /Choose creation/);
  assert.throws(() => validateSynthetic(syntheticParameters({ existingFoundryAgentStorageResourceId: existing.existingFoundryAgentStorageResourceId })), /Choose creation/);
  assert.throws(() => validateSynthetic(syntheticParameters({ ...existingNetwork, agentSubnetId: existingNetwork.logicIntegrationSubnetId })), /must be distinct/);
  assert.throws(() => validateSynthetic(syntheticParameters({ agentSubnetPrefix: '10.0.3.0/24' })), /must not overlap/);
  assert.throws(() => validateSynthetic(syntheticParameters({ agentSubnetPrefix: '10.0.4.0/28' })), /must be \/27/);
  assert.throws(() => validateSynthetic(syntheticParameters({ privateEndpointSubnetPrefix: '10.0.1.0/27' })), /multi-IP/);
  assert.throws(() => validateSynthetic(syntheticParameters({ foundryLocation: 'canadaeast' })), /same region/);
  assert.throws(() => validateSynthetic(syntheticParameters({ foundryAgentSearchSku: 'free' })), /Private Link/);
  assert.throws(() => validateSynthetic(syntheticParameters({ foundryAgentCosmosTotalThroughputLimit: 3000 })), /at least 5000/);
  assert.doesNotThrow(() => validateSynthetic(syntheticParameters({
    ...existingNetwork, agentSubnetId: `${syntheticVnet}/subnets/${'a'.repeat(63)}`,
  })));
  assert.throws(() => validateSynthetic(syntheticParameters({
    ...existingNetwork, agentSubnetId: `${syntheticVnet}/subnets/${'a'.repeat(64)}`,
  })), /63 UTF-8 bytes/);
  assert.throws(() => validateSynthetic(syntheticParameters({
    virtualNetworkAddressPrefix: '172.16.0.0/12',
    webIntegrationSubnetPrefix: '172.16.2.0/24', logicIntegrationSubnetPrefix: '172.16.3.0/24',
    privateEndpointSubnetPrefix: '172.16.1.0/24', agentSubnetPrefix: '172.16.4.0/24',
  })), /VNet must not overlap Foundry reserved/);
});

test('model capacity overrides reach every Foundry deployment and obsolete OpenAI inputs are rejected', () => {
  assert.equal(template.parameters.foundryModelDeploymentCapacity.defaultValue, 1);
  for (const prefix of ['foundry-cu-default-model', 'foundry-cu-alternate-model', 'foundry-cu-embedding-model']) {
    assert.equal(moduleDeployment(prefix).properties.parameters.skuCapacity.value,
      "[parameters('foundryModelDeploymentCapacity')]");
  }
  assert.doesNotThrow(() => validateSynthetic(syntheticParameters({ foundryModelDeploymentCapacity: 4 })));
  for (const value of [0, -1, 1.5, '2']) {
    assert.throws(() => validateSynthetic(syntheticParameters({ foundryModelDeploymentCapacity: value })), /positive integer/);
  }
  assert.throws(() => validateSynthetic(syntheticParameters({ openAiName: 'obsolete' })), /Unsupported parameter/);
});

test('azd resolves optional boolean/object/numeric overrides without changing defaults', () => {
  const environment = {
    AZURE_ENV_NAME: 'demo', DEPLOYMENT_STAGE: 'dev', AZURE_SUBSCRIPTION_ID: '11111111-1111-4111-8111-111111111111',
    AZURE_RESOURCE_GROUP: 'rg-synthetic-test', AZURE_TENANT_ID: '22222222-2222-4222-8222-222222222222',
    AZURE_LOCATION: 'canadacentral', INFRA_SQL_ADMIN_NAME: 'synthetic-admins',
    INFRA_SQL_ADMIN_OBJECT_ID: '33333333-3333-4333-8333-333333333333',
    INFRA_DOCUMENT_INTELLIGENCE_MODEL_ID: 'prebuilt-invoice',
    INFRA_ENABLE_FOUNDRY_AGENT_SERVICES: 'false',
    INFRA_EXISTING_PRIVATE_DNS_ZONE_IDS: '{}', INFRA_FOUNDRY_MODEL_DEPLOYMENT_CAPACITY: '4',
  };
  const document = validateAzdEnvironment(environment);
  assert.equal(document.parameters.enableFoundryAgentServices.value, false);
  assert.deepEqual(document.parameters.existingPrivateDnsZoneIds.value, {});
  assert.equal(document.parameters.foundryModelDeploymentCapacity.value, 4);
  assert.throws(() => validateAzdEnvironment({ ...environment, INFRA_ENABLE_FOUNDRY_AGENT_SERVICES: 'yes' }), /valid JSON/);
  assert.throws(() => validateAzdEnvironment({ ...environment, INFRA_EXISTING_PRIVATE_DNS_ZONE_IDS: '[]' }), /must be an object/);
});

test('read-only preflight blocks incompatible existing accounts without issuing writes', () => {
  const subnet = { addressPrefix: '10.0.4.0/24', delegations: [{ serviceName: 'Microsoft.App/environments' }] };
  const inputs = {
    subscription: '11111111-1111-4111-8111-111111111111', resourceGroup: 'rg-synthetic-test',
    accountName: 'foundry-synthetic', agentSubnetId: existingNetwork.agentSubnetId, location: 'canadacentral',
  };
  const requests = [];
  const read = (args) => {
    requests.push(args);
    if (args.includes('account')) return [];
    if (args.includes('subnet')) return subnet;
    return { location: 'canadacentral' };
  };
  assert.deepEqual(checkFoundryNetwork({ ...inputs, read }), { accountExists: false, subnetValidated: true });
  assert.ok(requests.every((args) => args.includes('list') || args.includes('show')));
  assert.throws(() => checkFoundryNetwork({ ...inputs, read: () => [{ name: 'foundry-synthetic', kind: 'AIServices', properties: {} }] }), /In-place conversion is not supported/);
  assert.throws(() => checkFoundryNetwork({ ...inputs, read: (args) => args.includes('account') ? [] : { ...subnet, delegations: [] } }), /delegated/);
  assert.throws(() => checkFoundryNetwork({ ...inputs, location: 'canadaeast', read }), /same region/);
  assert.throws(() => checkFoundryNetwork({
    ...inputs, read: (args) => args.includes('subnet') ? { ...subnet, addressPrefix: 'not-a-network/-1' } : read(args),
  }), /canonical IPv4 CIDR/);
  assert.throws(() => checkFoundryNetwork({
    ...inputs, read: (args) => args.includes('subnet') ? { ...subnet, addressPrefix: '10.0.4.0/28' } : read(args),
  }), /\/27 or larger/);
  for (const prefix of ['44.0.0.0/24', '172.30.0.0/24', '100.100.0.0/24']) {
    assert.throws(() => checkFoundryNetwork({
      ...inputs, read: (args) => args.includes('subnet') ? { ...subnet, addressPrefix: prefix } : read(args),
    }), /supported private IPv4 range/);
  }
  assert.doesNotThrow(() => checkFoundryNetwork({
    ...inputs, read: (args) => args.includes('subnet') ? { ...subnet, addressPrefix: '100.64.4.0/24' } : read(args),
  }));
  const noReads = () => assert.fail('Invalid explicit target must be rejected before Azure reads');
  assert.throws(() => checkFoundryNetwork({ ...inputs, resourceGroup: undefined, read: noReads }), /Explicit/);
  assert.throws(() => checkFoundryNetwork({ ...inputs, accountName: undefined, read: noReads }), /Explicit/);
});
