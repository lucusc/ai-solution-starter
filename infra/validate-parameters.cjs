const fs = require('node:fs');
const path = require('node:path');

const resourceNameParameters = new Set([
  'virtualNetworkName',
  'webAppName',
  'logicAppName',
  'webPlanName',
  'logicPlanName',
  'runtimeStorageName',
  'invoiceStorageName',
  'keyVaultName',
  'workflowContentShareName',
  'logAnalyticsWorkspaceName',
  'applicationInsightsName',
  'documentIntelligenceName',
  'foundryName',
  'foundryProjectName',
  'sqlServerName',
  'sqlDatabaseName',
  'foundryAgentSearchName',
  'foundryAgentStorageName',
  'foundryAgentCosmosName',
]);

const requiredStrings = [
  'targetSubscriptionId',
  'targetResourceGroupName',
  'tenantId',
  'location',
  'documentIntelligenceModelId',
  'sqlAdminName',
  'sqlAdminObjectId',
];

const networkDefaults = {
  virtualNetworkAddressPrefix: '10.0.0.0/16',
  webIntegrationSubnetPrefix: '10.0.2.0/24',
  logicIntegrationSubnetPrefix: '10.0.3.0/24',
  privateEndpointSubnetPrefix: '10.0.1.0/24',
};

const protectedSites = {
  dev: {
    web: 'goa-aicoe-dev-rpa-ef-web-app',
    logic: 'goa-aicoe-dev-logic-app',
  },
  prd: {
    web: 'goa-aicoe-prd-rpa-ef-web-app',
    logic: 'goa-aicoe-prd-rpa-ef-log-app',
  },
};

const protectedResourceGroups = new Set([
  'goa-aicoe-dev-rg-rpa-ef',
  'goa-aicoe_rg_development',
  'rg-goa-aicoe-dev-aireviewer',
  'goa-aicoe-prd-rg-rpa-ef',
  'goa-cc-aicoe_dev-rg-tor',
  'goa-cc-ident-rg-pdns',
  'defaultresourcegroup-ccan',
]);

const protectedDevelopmentResourceNames = new Set([
  'goa-aicoe-dev-logic-app',
  'goa-aicoe-dev-rpa-ef-web-app',
  'goaaicoergdevelopmeb983',
  'goaaicoedevrpaefblob',
  'goa-aicoe-dev-rpa-ef-kv',
  'goa-aicoe-dev-rpa-ef-sql-db-server',
  'goa-aicoe-dev-rpa-ef-doci',
  'goa-aicoe-dev-rpa-ef-aoai',
  'goa-aicoe-dev-foundry-resource',
  'kamalvegu-4403-resource',
]);

const protectedDevelopmentMonitoringNames = new Set([
  'goa-aicoe-dev-logic-app',
  'defaultworkspace-9f1bc11c-2511-484d-bcc8-30c02c67fc12-ccan',
]);

const requiredParameters = new Set([
  'environment',
  ...requiredStrings,
]);

const allowedParameters = new Set([
  ...requiredParameters,
  'assignRole',
  'invoiceContainerNames',
  'existingVirtualNetworkResourceId',
  'webIntegrationSubnetId',
  'logicIntegrationSubnetId',
  'privateEndpointSubnetId',
  'privateDnsMode',
  'existingPrivateDnsZoneIds',
  'enableFoundryAgentServices',
  'agentSubnetId',
  'agentSubnetPrefix',
  'createFoundryAgentSearch',
  'createFoundryAgentStorage',
  'createFoundryAgentCosmos',
  'existingFoundryAgentSearchResourceId',
  'existingFoundryAgentStorageResourceId',
  'existingFoundryAgentCosmosResourceId',
  'foundryAgentSearchSku',
  'foundryAgentSearchReplicaCount',
  'foundryAgentSearchPartitionCount',
  'foundryAgentCosmosServerless',
  'foundryAgentCosmosTotalThroughputLimit',
  'configureContentUnderstandingDefaults',
  ...resourceNameParameters,
  ...Object.keys(networkDefaults),
  'workloadId',
  'keyVaultSoftDeleteRetentionDays',
  'storageSoftDeleteRetentionDays',
  'logRetentionDays',
  'keyVaultSkuName',
  'webPlanSkuName',
  'logicPlanSkuName',
  'storageSkuName',
  'cognitiveServicesSkuName',
  'nodeRuntimeStack',
  'contentUnderstandingDefaultModelName',
  'contentUnderstandingDefaultModelVersion',
  'contentUnderstandingAlternateModelName',
  'contentUnderstandingAlternateModelVersion',
  'contentUnderstandingEmbeddingModelName',
  'contentUnderstandingEmbeddingModelVersion',
  'foundryModelDeploymentSkuName',
  'foundryModelDeploymentCapacity',
  'documentIntelligenceLocation',
  'foundryLocation',
  'sqlDatabaseSkuName',
  'sqlAdminPrincipalType',
  'sqlDatabaseSkuTier',
  'sqlDatabaseMaxSizeBytes',
  'sqlBackupStorageRedundancy',
  'sqlBackupRetentionDays',
  'sqlDatabaseCollation',
]);

const booleanParameters = new Set([
  'assignRole', 'enableFoundryAgentServices', 'createFoundryAgentSearch',
  'createFoundryAgentStorage', 'createFoundryAgentCosmos', 'foundryAgentCosmosServerless',
  'configureContentUnderstandingDefaults',
]);
const basePrivateDnsZoneNames = [
  'privatelink.azurewebsites.net', 'privatelink.blob.core.windows.net',
  'privatelink.file.core.windows.net', 'privatelink.queue.core.windows.net',
  'privatelink.table.core.windows.net', 'privatelink.vaultcore.azure.net',
  'privatelink.database.windows.net', 'privatelink.cognitiveservices.azure.com',
  'privatelink.openai.azure.com', 'privatelink.services.ai.azure.com',
  'privatelink.monitor.azure.com', 'privatelink.oms.opinsights.azure.com',
  'privatelink.ods.opinsights.azure.com', 'privatelink.agentsvc.azure-automation.net',
];

function enabled(parameters, name, defaultValue = true) {
  return Object.hasOwn(parameters, name) ? getValue(parameters, name) : defaultValue;
}

function requiredPrivateDnsZoneNames(parameters) {
  return [...basePrivateDnsZoneNames, ...(enabled(parameters, 'enableFoundryAgentServices')
    ? ['privatelink.search.windows.net', 'privatelink.documents.azure.com'] : [])];
}

function validatePrivateDns(parameters) {
  const mode = optionalText(parameters, 'privateDnsMode') ?? 'policy';
  if (!['policy', 'existing', 'create'].includes(mode)) {
    throw new Error('privateDnsMode must be policy, existing, or create.');
  }
  const zoneIds = parameters.existingPrivateDnsZoneIds?.value ?? {};
  if (!zoneIds || typeof zoneIds !== 'object' || Array.isArray(zoneIds)
    || Object.values(zoneIds).some((id) => typeof id !== 'string')) {
    throw new Error('existingPrivateDnsZoneIds must be an object mapping zone names to resource IDs.');
  }
  if (mode !== 'existing' && Object.keys(zoneIds).length) {
    throw new Error('existingPrivateDnsZoneIds is only accepted with privateDnsMode=existing.');
  }
  if (mode === 'create' && parameters.existingVirtualNetworkResourceId) {
    throw new Error('privateDnsMode=create requires a template-created VNet.');
  }
  if (mode !== 'existing') {
    return;
  }
  const requiredZones = requiredPrivateDnsZoneNames(parameters);
  const zoneIdPattern = /^\/subscriptions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/resourceGroups\/[^/]+\/providers\/Microsoft\.Network\/privateDnsZones\/([^/]+)$/i;
  for (const name of requiredZones) {
    if (!Object.hasOwn(zoneIds, name)) {
      throw new Error(`Missing existing private DNS zone: ${name}`);
    }
  }
  for (const [name, id] of Object.entries(zoneIds)) {
    const match = id.match(zoneIdPattern);
    if (!requiredZones.includes(name) || !match || match[1].toLowerCase() !== name) {
      throw new Error(`Existing private DNS zone name/resource ID is invalid: ${name}`);
    }
  }
  if (new Set(Object.values(zoneIds).map((id) => id.toLowerCase())).size !== Object.keys(zoneIds).length) {
    throw new Error('Existing private DNS zone resource IDs must be unique.');
  }
}

function validateAgentServices(parameters) {
  const agentsEnabled = enabled(parameters, 'enableFoundryAgentServices');
  for (const [suffix, provider] of [
    ['Search', 'Microsoft.Search/searchServices'],
    ['Storage', 'Microsoft.Storage/storageAccounts'],
    ['Cosmos', 'Microsoft.DocumentDB/databaseAccounts'],
  ]) {
    const existingName = `existingFoundryAgent${suffix}ResourceId`;
    const id = optionalText(parameters, existingName);
    if (!agentsEnabled) {
      if (id) {
        throw new Error(`${existingName} is not accepted when Foundry agents are disabled.`);
      }
      continue;
    }
    const create = enabled(parameters, `createFoundryAgent${suffix}`);
    if (create === Boolean(id)) {
      throw new Error(`Choose creation or an existing resource ID for Foundry agent ${suffix}.`);
    }
    if (id) {
      if (parameters[`foundryAgent${suffix}Name`]) {
        throw new Error(`Foundry agent ${suffix} name overrides are only accepted for created resources.`);
      }
      const prefixPattern = /^\/subscriptions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/resourceGroups\/[^/]+\/providers\/([^/]+\/[^/]+)\/[^/]+$/i;
      const match = id.match(prefixPattern);
      if (!match || match[1].toLowerCase() !== provider.toLowerCase()) {
        throw new Error(`Invalid existing resource ID: ${existingName}`);
      }
    }
  }
  for (const [name, pattern] of [
    ['foundryAgentSearchName', /^[a-z0-9][a-z0-9-]{0,58}[a-z0-9]$/],
    ['foundryAgentStorageName', /^[a-z0-9]{3,24}$/],
    ['foundryAgentCosmosName', /^[a-z0-9][a-z0-9-]{1,42}[a-z0-9]$/],
  ]) {
    const value = optionalText(parameters, name);
    if (value && (!pattern.test(value) || value.includes('--'))) {
      throw new Error(`Invalid Foundry agent resource name: ${name}`);
    }
  }
  const agentStorage = optionalText(parameters, 'foundryAgentStorageName');
  if (agentStorage && ['runtimeStorageName', 'invoiceStorageName']
    .some((name) => optionalText(parameters, name) === agentStorage)) {
    throw new Error('Foundry agent storage must be separate from runtime and invoice storage.');
  }
  const searchSku = optionalText(parameters, 'foundryAgentSearchSku') ?? 'basic';
  if (!['basic', 'standard', 'standard2', 'standard3'].includes(searchSku)) {
    throw new Error('foundryAgentSearchSku must support Private Link: basic, standard, standard2, or standard3.');
  }
  for (const name of ['foundryAgentSearchReplicaCount', 'foundryAgentSearchPartitionCount']) {
    const value = parameters[name]?.value ?? 1;
    if (!Number.isSafeInteger(value) || value < 1 || value > 12
      || (name === 'foundryAgentSearchPartitionCount' && ![1, 2, 3, 4, 6, 12].includes(value))
      || (searchSku === 'basic' && value > 3)) {
      throw new Error(`Invalid Search sizing for ${searchSku}: ${name}`);
    }
  }
  const throughputLimit = parameters.foundryAgentCosmosTotalThroughputLimit?.value ?? 5000;
  if (!Number.isSafeInteger(throughputLimit) || throughputLimit < 5000) {
    throw new Error('foundryAgentCosmosTotalThroughputLimit must be an integer of at least 5000 for the agent stores.');
  }
  if (agentsEnabled && parameters.foundryLocation
    && requireText(parameters, 'foundryLocation') !== requireText(parameters, 'location')) {
    throw new Error('Private Foundry agents and the application VNet must be in the same region.');
  }
}

function getValue(parameters, name) {
  const entry = parameters[name];
  if (!entry || !Object.hasOwn(entry, 'value')) {
    throw new Error(`Missing parameter: ${name}`);
  }
  return entry.value;
}

function requireText(parameters, name) {
  const value = getValue(parameters, name);
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Parameter must be a non-empty string: ${name}`);
  }
  return value.trim();
}

function optionalText(parameters, name) {
  return Object.hasOwn(parameters, name) ? requireText(parameters, name) : undefined;
}

function parseNetworkPrefix(value, name) {
  const match = typeof value === 'string' && value.match(/^((?:\d{1,3}\.){3}\d{1,3})\/([1-9]\d?)$/);
  if (!match) {
    throw new Error(`Parameter must be a canonical IPv4 CIDR: ${name}`);
  }
  const octets = match[1].split('.');
  const prefixLength = Number(match[2]);
  if (prefixLength > 28 || octets.some((octet) => Number(octet) > 255 || String(Number(octet)) !== octet)) {
    throw new Error(`IPv4 CIDR must provide at least 16 addresses without leading zeros: ${name}`);
  }
  const start = octets.reduce((address, octet) => address * 256 + Number(octet), 0);
  const size = 2 ** (32 - prefixLength);
  if (start % size !== 0) {
    throw new Error(`IPv4 CIDR must use a network address without host bits: ${name}`);
  }
  return { start, end: start + size - 1 };
}

const agentAddressRanges = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10']
  .map((prefix) => parseNetworkPrefix(prefix, 'agent private range'));
const agentReservedRanges = ['172.30.0.0/16', '172.31.0.0/16', '100.100.0.0/17', '100.100.192.0/19', '100.100.224.0/19']
  .map((prefix) => parseNetworkPrefix(prefix, 'agent reserved range'));

function validateAgentSubnetPrefix(prefix) {
  const subnet = parseNetworkPrefix(prefix, 'agent subnet');
  if (!agentAddressRanges.some((range) => subnet.start >= range.start && subnet.end <= range.end)
    || agentReservedRanges.some((range) => subnet.start <= range.end && range.start <= subnet.end)) {
    throw new Error('Foundry agent subnet must use a supported private IPv4 range without reserved overlaps.');
  }
  return subnet;
}

function validateAgentSubnetName(id) {
  if (Buffer.byteLength(id.slice(id.lastIndexOf('/') + 1), 'utf8') > 63) {
    throw new Error('Foundry agent subnet name must not exceed 63 UTF-8 bytes.');
  }
}

function validateNetwork(parameters) {
  const ranges = Object.fromEntries(Object.entries(networkDefaults).map(([name, defaultValue]) => [
    name, parseNetworkPrefix(Object.hasOwn(parameters, name) ? getValue(parameters, name) : defaultValue, name),
  ]));
  if (enabled(parameters, 'enableFoundryAgentServices')) {
    ranges.agentSubnetPrefix = validateAgentSubnetPrefix(parameters.agentSubnetPrefix?.value ?? '10.0.4.0/24');
    if (ranges.agentSubnetPrefix.end - ranges.agentSubnetPrefix.start + 1 < 32) {
      throw new Error('The Foundry agent subnet must be /27 or larger.');
    }
  }
  const privateEndpointRange = ranges.privateEndpointSubnetPrefix;
  // AMPLS and Foundry use multiple IP configurations; endpoint count is not an IP budget.
  if (privateEndpointRange.end - privateEndpointRange.start + 1 < 64) {
    throw new Error('privateEndpointSubnetPrefix must be /26 or larger for multi-IP private endpoints and headroom.');
  }
  const vnet = ranges.virtualNetworkAddressPrefix;
  if (enabled(parameters, 'enableFoundryAgentServices')
    && agentReservedRanges.some((range) => vnet.start <= range.end && range.start <= vnet.end)) {
    throw new Error('The agent VNet must not overlap Foundry reserved address ranges.');
  }
  const privateRanges = [
    [0x0a000000, 0x0affffff],
    [0xac100000, 0xac1fffff],
    [0xc0a80000, 0xc0a8ffff],
  ];
  if (!privateRanges.some(([start, end]) => vnet.start >= start && vnet.end <= end)) {
    throw new Error('virtualNetworkAddressPrefix must be within RFC 1918 private address space.');
  }
  const subnets = Object.entries(ranges).filter(([name]) => name !== 'virtualNetworkAddressPrefix');
  for (const [index, [name, subnet]] of subnets.entries()) {
    if (subnet.start < vnet.start || subnet.end > vnet.end) {
      throw new Error(`Subnet must be contained in virtualNetworkAddressPrefix: ${name}`);
    }
    for (const [otherName, other] of subnets.slice(0, index)) {
      if (subnet.start <= other.end && other.start <= subnet.end) {
        throw new Error(`Subnet prefixes must not overlap: ${name}, ${otherName}`);
      }
    }
  }
}

function validateNetworkSelection(parameters) {
  const networkIds = [
    'existingVirtualNetworkResourceId',
    'webIntegrationSubnetId',
    'logicIntegrationSubnetId',
    'privateEndpointSubnetId',
  ];
  const providedIds = networkIds.filter((name) => Object.hasOwn(parameters, name));
  if (providedIds.length === 0) {
    if (parameters.agentSubnetId) {
      throw new Error('agentSubnetId is only accepted with an existing VNet.');
    }
    validateNetwork(parameters);
    return;
  }
  if (providedIds.length !== networkIds.length) {
    throw new Error('Existing network mode requires the VNet resource ID and all three subnet IDs.');
  }

  const [vnetId, ...subnetIds] = networkIds.map((name) => requireText(parameters, name));
  if (enabled(parameters, 'enableFoundryAgentServices')) {
    const id = requireText(parameters, 'agentSubnetId');
    validateAgentSubnetName(id);
    subnetIds.push(id);
  } else if (parameters.agentSubnetId) {
    throw new Error('agentSubnetId is not accepted when Foundry agents are disabled.');
  }
  const networkResourceIdPattern = /^\/subscriptions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/resourceGroups\/[^/]+\/providers\/Microsoft\.Network\/virtualNetworks\/[^/]+$/i;
  if (!networkResourceIdPattern.test(vnetId)) {
    throw new Error('existingVirtualNetworkResourceId must be a full Azure virtual network resource ID.');
  }
  const subnetResourceIdPattern = /^\/subscriptions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/resourceGroups\/[^/]+\/providers\/Microsoft\.Network\/virtualNetworks\/[^/]+\/subnets\/[^/]+$/i;
  const vnetIdPrefix = `${vnetId}/subnets/`;
  for (const [index, subnetId] of subnetIds.entries()) {
    if (!subnetResourceIdPattern.test(subnetId)
      || !subnetId.toLowerCase().startsWith(vnetIdPrefix.toLowerCase())) {
      throw new Error(`${networkIds[index + 1] ?? 'agentSubnetId'} must be a full subnet resource ID belonging to existingVirtualNetworkResourceId.`);
    }
    if (new Set(subnetIds.map((id) => id.toLowerCase())).size !== subnetIds.length) {
      throw new Error('Integration, endpoint and agent subnets must be distinct.');
    }
  }
}

function validateParameters(document, target) {
  if (!document || typeof document !== 'object' || !document.parameters) {
    throw new Error('Parameter file must contain a parameters object.');
  }

  const parameters = document.parameters;
  for (const name of Object.keys(parameters)) {
    if (!allowedParameters.has(name)) {
      throw new Error(`Unsupported parameter name (credentials are not accepted): ${name}`);
    }
  }

  for (const name of booleanParameters) {
    if (Object.hasOwn(parameters, name) && typeof getValue(parameters, name) !== 'boolean') {
      throw new Error(`${name} must be a boolean.`);
    }
  }

  if (Object.hasOwn(parameters, 'workloadId')) {
    const workloadId = getValue(parameters, 'workloadId');
    if (typeof workloadId !== 'string' || !/^[a-z][a-z0-9]{0,7}$/.test(workloadId)) {
      throw new Error('workloadId must be 1-8 lowercase letters or digits, starting with a letter.');
    }
  }

  const environment = requireText(parameters, 'environment');
  if (!Object.hasOwn(protectedSites, environment)) {
    throw new Error('Environment must be dev or prd.');
  }
  if (environment !== target.environment) {
    throw new Error('Selected environment does not match the parameter file.');
  }

  const subscriptionId = requireText(parameters, 'targetSubscriptionId');
  const resourceGroupName = requireText(parameters, 'targetResourceGroupName');
  if (!/^[0-9a-f-]{36}$/i.test(subscriptionId)) {
    throw new Error('Parameter must be a subscription GUID: targetSubscriptionId');
  }
  if (subscriptionId.toLowerCase() !== target.subscription.toLowerCase()) {
    throw new Error('Selected subscription does not match the parameter file.');
  }
  if (resourceGroupName.toLowerCase() !== target.resourceGroup.toLowerCase()) {
    throw new Error('Selected resource group does not match the parameter file.');
  }
  if (protectedResourceGroups.has(resourceGroupName.toLowerCase())) {
    throw new Error('An existing application, shared, or platform resource group is protected; provision into a new dedicated resource group.');
  }

  const tenantId = requireText(parameters, 'tenantId');
  if (!/^[0-9a-f-]{36}$/i.test(tenantId)) {
    throw new Error('Parameter must be a tenant GUID: tenantId');
  }

  for (const name of requiredStrings.slice(4)) {
    requireText(parameters, name);
  }
  for (const name of resourceNameParameters) {
    if (Object.hasOwn(parameters, name)) {
      requireText(parameters, name);
    }
  }
  const virtualNetworkName = optionalText(parameters, 'virtualNetworkName');
  if (virtualNetworkName !== undefined && !/^[a-z0-9][a-z0-9._-]{0,62}[a-z0-9_]$/i.test(virtualNetworkName)) {
    throw new Error('Virtual network name must be 2-64 characters with valid Azure naming characters.');
  }
  validateNetworkSelection(parameters);
  validatePrivateDns(parameters);
  validateAgentServices(parameters);

  const webAppName = optionalText(parameters, 'webAppName');
  const logicAppName = optionalText(parameters, 'logicAppName');
  for (const [name, value] of [['webAppName', webAppName], ['logicAppName', logicAppName]]) {
    if (value !== undefined && !/^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])$/i.test(value)) {
      throw new Error(`App Service site name is invalid: ${name}`);
    }
  }
  for (const name of ['documentIntelligenceName', 'foundryName']) {
    if (!Object.hasOwn(parameters, name)) {
      continue;
    }
    const value = requireText(parameters, name);
    if (!/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])$/i.test(value)) {
      throw new Error(`Cognitive Services account name is invalid: ${name}`);
    }
    if (protectedDevelopmentResourceNames.has(value.toLowerCase())) {
      throw new Error(`An existing development AI resource is protected: ${name}`);
    }
  }
  const aiNames = ['documentIntelligenceName', 'foundryName']
    .map((name) => optionalText(parameters, name)?.toLowerCase())
    .filter((name) => name !== undefined);
  if (new Set(aiNames).size !== aiNames.length) {
    throw new Error('Document Intelligence and Foundry must use distinct account names.');
  }
  const foundryProjectName = optionalText(parameters, 'foundryProjectName');
  if (foundryProjectName !== undefined && !/^[a-z0-9][a-z0-9_-]{0,62}[a-z0-9]$/i.test(foundryProjectName)) {
    throw new Error('Foundry project name must be 2-64 letters, digits, internal hyphens or underscores.');
  }
  for (const name of ['documentIntelligenceLocation', 'foundryLocation']) {
    if (Object.hasOwn(parameters, name) && !/^[a-z0-9]+$/.test(requireText(parameters, name))) {
      throw new Error(`AI location override must be an Azure region name: ${name}`);
    }
  }
  const contentUnderstandingModelNames = [
    'contentUnderstandingDefaultModelName',
    'contentUnderstandingAlternateModelName',
    'contentUnderstandingEmbeddingModelName',
  ].map((name) => optionalText(parameters, name));
  for (const [index, name] of [
    'contentUnderstandingDefaultModelName',
    'contentUnderstandingAlternateModelName',
    'contentUnderstandingEmbeddingModelName',
  ].entries()) {
    const modelName = contentUnderstandingModelNames[index];
    if (modelName !== undefined && !/^[a-z0-9][a-z0-9.-]{0,127}$/i.test(modelName)) {
      throw new Error(`Content Understanding model name is invalid: ${name}`);
    }
  }
  for (const name of [
    'contentUnderstandingDefaultModelVersion',
    'contentUnderstandingAlternateModelVersion',
    'contentUnderstandingEmbeddingModelVersion',
  ]) {
    const version = optionalText(parameters, name);
    if (version !== undefined && !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(version)) {
      throw new Error(`Content Understanding model version is invalid: ${name}`);
    }
  }
  if (Object.hasOwn(parameters, 'foundryModelDeploymentSkuName')
    && !/^[a-z][a-z0-9]{0,63}$/i.test(requireText(parameters, 'foundryModelDeploymentSkuName'))) {
    throw new Error('foundryModelDeploymentSkuName must be a non-empty SKU identifier.');
  }
  if (Object.hasOwn(parameters, 'foundryModelDeploymentCapacity')) {
    const capacity = getValue(parameters, 'foundryModelDeploymentCapacity');
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new Error('foundryModelDeploymentCapacity must be a positive integer.');
    }
  }
  if (webAppName?.toLowerCase() === protectedSites[environment].web.toLowerCase()) {
    throw new Error('The existing web app is protected and cannot be an infrastructure target.');
  }
  if (logicAppName?.toLowerCase() === protectedSites[environment].logic.toLowerCase()) {
    throw new Error('The existing Logic App is protected and cannot be an infrastructure target.');
  }
  if (webAppName !== undefined && logicAppName !== undefined
    && webAppName.toLowerCase() === logicAppName.toLowerCase()) {
    throw new Error('The new Web App and Logic App names must be distinct.');
  }

  const runtimeStorageName = optionalText(parameters, 'runtimeStorageName');
  const invoiceStorageName = optionalText(parameters, 'invoiceStorageName');
  if (runtimeStorageName !== undefined && invoiceStorageName !== undefined
    && runtimeStorageName.toLowerCase() === invoiceStorageName.toLowerCase()) {
    throw new Error('Runtime and invoice storage must be separate accounts.');
  }
  if ([runtimeStorageName, invoiceStorageName].some((value) => value !== undefined && !/^[a-z0-9]{3,24}$/.test(value))) {
    throw new Error('Storage account names must be 3-24 lowercase letters or digits.');
  }
  if (protectedDevelopmentResourceNames.has(runtimeStorageName?.toLowerCase())
    || protectedDevelopmentResourceNames.has(invoiceStorageName?.toLowerCase())) {
    throw new Error('An existing development storage account is protected and cannot be an infrastructure target.');
  }

  const keyVaultName = optionalText(parameters, 'keyVaultName');
  if (keyVaultName !== undefined && (!/^[a-zA-Z][a-zA-Z0-9-]{1,22}[a-zA-Z0-9]$/.test(keyVaultName)
    || keyVaultName.includes('--') || protectedDevelopmentResourceNames.has(keyVaultName.toLowerCase()))) {
    throw new Error('Key Vault name is invalid or matches a protected development resource.');
  }

  for (const name of ['applicationInsightsName', 'logAnalyticsWorkspaceName']) {
    if (!Object.hasOwn(parameters, name)) {
      continue;
    }
    const value = requireText(parameters, name);
    if (protectedDevelopmentMonitoringNames.has(value.toLowerCase())) {
      throw new Error(`An existing development monitoring resource is protected: ${name}`);
    }
  }
  if (parameters.keyVaultSkuName
    && !['standard', 'premium'].includes(requireText(parameters, 'keyVaultSkuName'))) {
    throw new Error('keyVaultSkuName must be standard or premium.');
  }

  const sqlServerName = optionalText(parameters, 'sqlServerName');
  if (sqlServerName !== undefined && (!/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(sqlServerName)
    || protectedDevelopmentResourceNames.has(sqlServerName))) {
    throw new Error('SQL server name is invalid or matches a protected development resource.');
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requireText(parameters, 'sqlAdminObjectId'))) {
    throw new Error('sqlAdminObjectId must be the Entra user or group object ID.');
  }
  if (Object.hasOwn(parameters, 'sqlAdminPrincipalType')
    && !['User', 'Group'].includes(getValue(parameters, 'sqlAdminPrincipalType'))) {
    throw new Error('sqlAdminPrincipalType must be User or Group.');
  }

  const contentShareName = optionalText(parameters, 'workflowContentShareName');
  if (contentShareName !== undefined && (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(contentShareName)
    || contentShareName.includes('--'))) {
    throw new Error('Workflow content share name must be 3-63 lowercase letters, digits, or internal hyphens.');
  }

  if (Object.hasOwn(parameters, 'invoiceContainerNames')) {
    const containers = getValue(parameters, 'invoiceContainerNames');
    if (!Array.isArray(containers) || containers.length === 0) {
      throw new Error('At least one invoice container name is required.');
    }
    if (containers[0] === 'instructions') {
      throw new Error('The upload container (first invoiceContainerNames entry) must not be instructions.');
    }
    for (const containerName of containers) {
      if (typeof containerName !== 'string'
        || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(containerName)
        || containerName.includes('--')) {
        throw new Error('Invoice container names must be 3-63 lowercase letters, digits, or internal hyphens.');
      }
    }
    if (new Set(containers).size !== containers.length) {
      throw new Error('Invoice container names must be unique.');
    }
  }

  return {
    environment,
    resourceGroupName,
    subscriptionId,
  };
}

function parseArguments(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!['--environment', '--subscription', '--resource-group', '--parameters'].includes(key) || !value) {
      throw new Error('Usage: node infra/validate-parameters.cjs --environment dev|prd --subscription <id> --resource-group <name> --parameters <file>');
    }
    if (Object.hasOwn(values, key)) {
      throw new Error(`Duplicate argument: ${key}`);
    }
    values[key] = value;
  }
  if (Object.keys(values).length !== 4) {
    throw new Error('All four arguments are required: --environment, --subscription, --resource-group, and --parameters.');
  }
  return values;
}

if (require.main === module) {
  try {
    const args = parseArguments(process.argv.slice(2));
    const parameterPath = path.resolve(args['--parameters']);
    let document;
    try {
      document = JSON.parse(fs.readFileSync(parameterPath, 'utf8'));
    } catch (error) {
      throw new Error(`Cannot read valid parameter JSON at ${parameterPath}: ${error.message}`);
    }
    const target = validateParameters(document, {
      environment: args['--environment'],
      subscription: args['--subscription'],
      resourceGroup: args['--resource-group'],
    });
    console.log(`Validated ${target.environment} infrastructure parameters. No Azure access or deployment was performed.`);
  } catch (error) {
    console.error(`Infrastructure parameter validation failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { allowedParameters, requiredParameters, resourceNameParameters, booleanParameters, requiredPrivateDnsZoneNames, validateAgentSubnetPrefix, validateAgentSubnetName, validateParameters };
