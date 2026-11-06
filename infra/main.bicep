targetScope = 'resourceGroup'

@allowed([
  'dev'
  'prd'
])
param environment string

param assignRole bool = true

@minLength(1)
param targetSubscriptionId string

@minLength(1)
param targetResourceGroupName string

@minLength(1)
param tenantId string

@minLength(1)
param location string

@minLength(1)
@maxLength(8)
param workloadId string = 'rpaef'

@maxLength(60)
param webAppName string = ''

@maxLength(60)
param logicAppName string = ''

@maxLength(60)
param webPlanName string = ''

@maxLength(60)
param logicPlanName string = ''

@maxLength(24)
param runtimeStorageName string = ''

@maxLength(24)
param invoiceStorageName string = ''

@maxLength(24)
param keyVaultName string = ''

@maxLength(63)
param workflowContentShareName string = ''

@maxLength(63)
param logAnalyticsWorkspaceName string = ''

@maxLength(260)
param applicationInsightsName string = ''

@maxLength(64)
param documentIntelligenceName string = ''

@maxLength(64)
param foundryName string = ''

@maxLength(64)
param foundryProjectName string = ''

@minLength(1)
param contentUnderstandingDefaultModelName string = 'gpt-5.6-luna'

@minLength(1)
param contentUnderstandingDefaultModelVersion string = '2026-07-09'

@minLength(1)
param contentUnderstandingAlternateModelName string = 'gpt-6.1-sol'

@minLength(1)
param contentUnderstandingAlternateModelVersion string = '2026-09-29'

@minLength(1)
param contentUnderstandingEmbeddingModelName string = 'text-embedding-3-large'

@minLength(1)
param contentUnderstandingEmbeddingModelVersion string = '1'

@minLength(1)
param documentIntelligenceModelId string

@minLength(1)
param invoiceContainerNames array = [
  'invoices'
  'raw-json'
  'reviewed-json'
  'approved-json'
  'completed-invoices'
  'failed-invoices'
  'errors'
]

@maxLength(64)
param virtualNetworkName string = ''

param existingVirtualNetworkResourceId string = ''
param webIntegrationSubnetId string = ''
param logicIntegrationSubnetId string = ''
param privateEndpointSubnetId string = ''

param virtualNetworkAddressPrefix string = '10.0.0.0/16'
param webIntegrationSubnetPrefix string = '10.0.2.0/24'
param logicIntegrationSubnetPrefix string = '10.0.3.0/24'
param privateEndpointSubnetPrefix string = '10.0.1.0/24'

@allowed(['policy', 'existing', 'create'])
param privateDnsMode string = 'policy'
param existingPrivateDnsZoneIds {
  *: string
} = {}

param enableFoundryAgentServices bool = true
param agentSubnetId string = ''
param agentSubnetPrefix string = '10.0.4.0/24'
param createFoundryAgentSearch bool = true
param createFoundryAgentStorage bool = true
param createFoundryAgentCosmos bool = true
param existingFoundryAgentSearchResourceId string = ''
param existingFoundryAgentStorageResourceId string = ''
param existingFoundryAgentCosmosResourceId string = ''
param foundryAgentSearchName string = ''
param foundryAgentStorageName string = ''
param foundryAgentCosmosName string = ''
@allowed(['basic', 'standard', 'standard2', 'standard3'])
param foundryAgentSearchSku string = 'basic'
@minValue(1)
@maxValue(12)
param foundryAgentSearchReplicaCount int = 1
@minValue(1)
@maxValue(12)
param foundryAgentSearchPartitionCount int = 1
param foundryAgentCosmosServerless bool = true
@minValue(5000)
param foundryAgentCosmosTotalThroughputLimit int = 5000
param configureContentUnderstandingDefaults bool = false

@maxLength(63)
param sqlServerName string = ''

@maxLength(128)
param sqlDatabaseName string = ''

@minLength(1)
param sqlAdminName string

@minLength(36)
@maxLength(36)
param sqlAdminObjectId string

@allowed([
  'User'
  'Group'
])
param sqlAdminPrincipalType string = 'Group'

@minValue(7)
@maxValue(90)
param keyVaultSoftDeleteRetentionDays int = 90

@minValue(7)
@maxValue(365)
param storageSoftDeleteRetentionDays int = 7

@minValue(30)
@maxValue(730)
param logRetentionDays int = 30

@allowed([
  'standard'
  'premium'
])
param keyVaultSkuName string = 'standard'

param webPlanSkuName string = 'B1'
param logicPlanSkuName string = 'WS1'
param storageSkuName string = 'Standard_LRS'
param cognitiveServicesSkuName string = 'S0'
param nodeRuntimeStack string = 'NODE|22-lts'
param documentIntelligenceLocation string = location
param foundryLocation string = location

param foundryModelDeploymentSkuName string = 'GlobalStandard'
@minValue(1)
param foundryModelDeploymentCapacity int = 1

param sqlDatabaseSkuName string = 'Basic'
param sqlDatabaseSkuTier string = 'Basic'
param sqlDatabaseMaxSizeBytes int = 2147483648
@allowed([
  'Local'
  'Zone'
  'Geo'
])
param sqlBackupStorageRedundancy string = 'Local'
@minValue(1)
@maxValue(35)
param sqlBackupRetentionDays int = 7
param sqlDatabaseCollation string = 'SQL_Latin1_General_CP1_CI_AS'

var workload = workloadId
var resourceToken = take(uniqueString(toLower(resourceGroup().id), workload, environment), 8)
var nameSuffix = '${workload}-${environment}-${resourceToken}'
var useExistingNetwork = !empty(existingVirtualNetworkResourceId)
var resourceNames = {
  virtualNetwork: empty(virtualNetworkName) ? 'vnet-${nameSuffix}' : virtualNetworkName
  webApp: empty(webAppName) ? 'app-${nameSuffix}' : webAppName
  logicApp: empty(logicAppName) ? 'logic-${nameSuffix}' : logicAppName
  webPlan: empty(webPlanName) ? 'asp-${workload}-web-${environment}-${resourceToken}' : webPlanName
  logicPlan: empty(logicPlanName) ? 'asp-${workload}-logic-${environment}-${resourceToken}' : logicPlanName
  runtimeStorage: empty(runtimeStorageName) ? 'st${workload}${environment}rt${resourceToken}' : runtimeStorageName
  invoiceStorage: empty(invoiceStorageName) ? 'st${workload}${environment}inv${resourceToken}' : invoiceStorageName
  keyVault: empty(keyVaultName) ? 'kv-${nameSuffix}' : keyVaultName
  workflowContentShare: empty(workflowContentShareName) ? 'share-${nameSuffix}' : workflowContentShareName
  logAnalyticsWorkspace: empty(logAnalyticsWorkspaceName) ? 'log-${nameSuffix}' : logAnalyticsWorkspaceName
  applicationInsights: empty(applicationInsightsName) ? 'appi-${nameSuffix}' : applicationInsightsName
  documentIntelligence: empty(documentIntelligenceName) ? 'di-${nameSuffix}' : documentIntelligenceName
  foundry: empty(foundryName) ? 'aif-${nameSuffix}' : foundryName
  foundryProject: empty(foundryProjectName) ? 'proj-${nameSuffix}' : foundryProjectName
  sqlServer: empty(sqlServerName) ? 'sql-${nameSuffix}' : sqlServerName
  sqlDatabase: empty(sqlDatabaseName) ? 'sqldb-${nameSuffix}' : sqlDatabaseName
  agentSearch: empty(foundryAgentSearchName) ? 'srch-${nameSuffix}' : foundryAgentSearchName
  agentStorage: empty(foundryAgentStorageName) ? 'st${workload}${environment}ag${resourceToken}' : foundryAgentStorageName
  agentCosmos: empty(foundryAgentCosmosName) ? 'cosmos-${nameSuffix}' : foundryAgentCosmosName
}
var monitoringPrivateLinkScopeName = 'ampls-${nameSuffix}'

var tags = {
  application: 'rpa-ef'
  environment: environment
  managedBy: 'Bicep'
}

resource workflowsIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${workload}-workflow-${environment}-${resourceToken}'
  location: location
  tags: tags
}

module applicationNetwork 'modules/networking/application-network.bicep' = {
  name: 'application-network-${environment}'
  params: {
    addressPrefix: virtualNetworkAddressPrefix
    existingVirtualNetworkResourceId: existingVirtualNetworkResourceId
    existingWebIntegrationSubnetId: webIntegrationSubnetId
    existingLogicIntegrationSubnetId: logicIntegrationSubnetId
    existingPrivateEndpointSubnetId: privateEndpointSubnetId
    location: location
    name: resourceNames.virtualNetwork
    useExistingNetwork: useExistingNetwork
    webIntegrationSubnetPrefix: webIntegrationSubnetPrefix
    logicIntegrationSubnetPrefix: logicIntegrationSubnetPrefix
    privateEndpointSubnetPrefix: privateEndpointSubnetPrefix
    enableFoundryAgentServices: enableFoundryAgentServices
    agentSubnetPrefix: agentSubnetPrefix
    existingAgentSubnetId: agentSubnetId
    tags: tags
  }
}

module monitoring 'modules/monitor/monitoring.bicep' = {
  name: 'monitoring-${environment}'
  params: {
    applicationInsightsName: resourceNames.applicationInsights
    location: location
    logAnalyticsWorkspaceName: resourceNames.logAnalyticsWorkspace
    logRetentionDays: logRetentionDays
    privateLinkScopeName: monitoringPrivateLinkScopeName
    tags: tags
  }
}

module vault 'modules/security/key-vault.bicep' = {
  name: 'key-vault-${environment}'
  params: {
    keyVaultName: resourceNames.keyVault
    keyVaultSkuName: keyVaultSkuName
    keyVaultSoftDeleteRetentionDays: keyVaultSoftDeleteRetentionDays
    location: location
    tags: tags
    tenantId: tenantId
  }
}

module runtimeStorage 'modules/storage/runtime-storage.bicep' = {
  name: 'runtime-storage-${environment}'
  params: {
    location: location
    storageName: resourceNames.runtimeStorage
    storageSkuName: storageSkuName
    storageSoftDeleteRetentionDays: storageSoftDeleteRetentionDays
    tags: tags
    workflowContentShareName: resourceNames.workflowContentShare
  }
}

module invoiceStorage 'modules/storage/invoice-storage.bicep' = {
  name: 'invoice-storage-${environment}'
  params: {
    containerNames: union(invoiceContainerNames, ['instructions'])
    location: location
    storageName: resourceNames.invoiceStorage
    storageSkuName: storageSkuName
    storageSoftDeleteRetentionDays: storageSoftDeleteRetentionDays
    tags: tags
  }
}

module webPlan 'modules/host/appservice-plan.bicep' = {
  name: 'web-plan-${environment}'
  params: {
    kind: 'linux'
    location: location
    planName: resourceNames.webPlan
    reserved: true
    skuName: webPlanSkuName
    tags: tags
  }
}

module logicPlan 'modules/host/appservice-plan.bicep' = {
  name: 'logic-plan-${environment}'
  params: {
    kind: 'workflowapp'
    location: location
    planName: resourceNames.logicPlan
    reserved: false
    skuName: logicPlanSkuName
    tags: tags
  }
}

module documentIntelligence 'modules/ai/document-intelligence.bicep' = {
  name: 'document-intelligence-${environment}'
  params: {
    documentIntelligenceName: resourceNames.documentIntelligence
    location: documentIntelligenceLocation
    skuName: cognitiveServicesSkuName
    tags: tags
  }
}

module foundry 'modules/ai/foundry.bicep' = {
  name: 'foundry-${environment}'
  params: {
    baseName: '${workload}-${environment}'
    resourceToken: resourceToken
    foundryName: resourceNames.foundry
    foundryProjectName: resourceNames.foundryProject
    location: foundryLocation
    skuName: cognitiveServicesSkuName
    tags: tags
    agentSubnetResourceId: applicationNetwork.outputs.agentSubnetId
  }
}

module agentSearch 'modules/ai/agent-search.bicep' = if (enableFoundryAgentServices) {
  name: 'agent-search-${environment}'
  params: {
    createResource: createFoundryAgentSearch
    existingResourceId: existingFoundryAgentSearchResourceId
    name: resourceNames.agentSearch
    location: foundryLocation
    tags: tags
    sku: foundryAgentSearchSku
    replicaCount: foundryAgentSearchReplicaCount
    partitionCount: foundryAgentSearchPartitionCount
  }
}

module agentStorage 'modules/ai/agent-storage.bicep' = if (enableFoundryAgentServices) {
  name: 'agent-storage-${environment}'
  params: {
    createResource: createFoundryAgentStorage
    existingResourceId: existingFoundryAgentStorageResourceId
    name: resourceNames.agentStorage
    location: foundryLocation
    tags: tags
    sku: storageSkuName
  }
}

module agentCosmos 'modules/ai/agent-cosmos.bicep' = if (enableFoundryAgentServices) {
  name: 'agent-cosmos-${environment}'
  params: {
    createResource: createFoundryAgentCosmos
    existingResourceId: existingFoundryAgentCosmosResourceId
    name: resourceNames.agentCosmos
    location: foundryLocation
    tags: tags
    serverless: foundryAgentCosmosServerless
    totalThroughputLimit: foundryAgentCosmosTotalThroughputLimit
  }
}

module contentUnderstandingDefaultModelDeployment 'modules/ai/openai-model-deployment.bicep' = {
  name: 'foundry-cu-default-model-${environment}'
  dependsOn: [
    foundry
  ]
  params: {
    accountName: resourceNames.foundry
    deploymentName: 'cu-gpt-5-6-luna'
    modelName: contentUnderstandingDefaultModelName
    modelVersion: contentUnderstandingDefaultModelVersion
    skuCapacity: foundryModelDeploymentCapacity
    skuName: foundryModelDeploymentSkuName
  }
}

module contentUnderstandingAlternateModelDeployment 'modules/ai/openai-model-deployment.bicep' = {
  name: 'foundry-cu-alternate-model-${environment}'
  dependsOn: [
    contentUnderstandingDefaultModelDeployment
  ]
  params: {
    accountName: resourceNames.foundry
    deploymentName: 'cu-gpt-6-1-sol'
    modelName: contentUnderstandingAlternateModelName
    modelVersion: contentUnderstandingAlternateModelVersion
    skuCapacity: foundryModelDeploymentCapacity
    skuName: foundryModelDeploymentSkuName
  }
}

module contentUnderstandingEmbeddingModelDeployment 'modules/ai/openai-model-deployment.bicep' = {
  name: 'foundry-cu-embedding-model-${environment}'
  dependsOn: [
    contentUnderstandingAlternateModelDeployment
  ]
  params: {
    accountName: resourceNames.foundry
    deploymentName: 'cu-text-embedding-3-large'
    modelName: contentUnderstandingEmbeddingModelName
    modelVersion: contentUnderstandingEmbeddingModelVersion
    skuCapacity: foundryModelDeploymentCapacity
    skuName: foundryModelDeploymentSkuName
  }
}

module webApp 'modules/host/web-app.bicep' = {
  name: 'web-app-${environment}'
  params: {
    appSettings: {
      RUNNING_IN_PRODUCTION: 'true'
      AZURE_STORAGE_ACCOUNT: resourceNames.invoiceStorage
      AZURE_STORAGE_ENDPOINT: invoiceStorage.outputs.blobEndpoint
      AZURE_STORAGE_CONTAINER: invoiceContainerNames[0]
      LOGIC_APP_BACKEND_URL: 'https://${resourceNames.logicApp}.azurewebsites.net'
    }
    integrationSubnetId: applicationNetwork.outputs.webIntegrationSubnetId
    location: location
    name: resourceNames.webApp
    nodeRuntimeStack: nodeRuntimeStack
    planResourceId: webPlan.outputs.planResourceId
    tags: tags
    workspaceResourceId: monitoring.outputs.workspaceResourceId
  }
}

module logicApp 'modules/host/logic-app.bicep' = {
  name: 'logic-app-${environment}'
  dependsOn: [
    runtimeStorageAccess
  ]
  params: {
    appSettings: {
      APP_KIND: 'workflowApp'
      FUNCTIONS_EXTENSION_VERSION: '~4'
      FUNCTIONS_WORKER_RUNTIME: 'dotnet'
      AzureWebJobsStorage__credential: 'managedIdentity'
      AzureWebJobsStorage__managedIdentityResourceId: workflowsIdentity.id
      AzureWebJobsStorage__blobServiceUri: runtimeStorage.outputs.blobEndpoint
      AzureWebJobsStorage__queueServiceUri: runtimeStorage.outputs.queueEndpoint
      AzureWebJobsStorage__tableServiceUri: runtimeStorage.outputs.tableEndpoint
      WORKFLOWS_IDENTITY_RESOURCE_ID: workflowsIdentity.id
      AZURE_STORAGE_ACCOUNT: resourceNames.invoiceStorage
      AZURE_STORAGE_ENDPOINT: invoiceStorage.outputs.blobEndpoint
      AZURE_STORAGE_INPUT_CONTAINER: invoiceContainerNames[0]
      AZURE_STORAGE_INSTRUCTIONS_CONTAINER: 'instructions'
      AZURE_STORAGE_SYSTEM_INSTRUCTIONS_FILE: 'system.md'
      AZURE_STORAGE_PROCESSING_INSTRUCTIONS_FILE: 'processing.md'
      AZURE_FOUNDRY_INFERENCE_ENDPOINT: foundry.outputs.inferenceEndpoint
      AZURE_FOUNDRY_DEPLOYMENT_NAME: 'cu-gpt-5-6-luna'
      AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT: documentIntelligence.outputs.endpoint
      AZURE_DOCUMENT_INTELLIGENCE_MODEL_ID: documentIntelligenceModelId
      'Workflows.invoice-extractor-api-daily-report.FlowState': 'Disabled'
      'Workflows.invoice-extractor-ocr.FlowState': 'Disabled'
    }
    integrationSubnetId: applicationNetwork.outputs.logicIntegrationSubnetId
    location: location
    name: resourceNames.logicApp
    planResourceId: logicPlan.outputs.planResourceId
    tags: tags
    workspaceResourceId: monitoring.outputs.workspaceResourceId
    workflowsIdentityResourceId: workflowsIdentity.id
  }
}

module invoiceStorageAccess 'modules/security/storage-access.bicep' = {
  name: 'invoice-storage-access-${environment}'
  params: {
    storageName: resourceNames.invoiceStorage
    assignRole: assignRole
    assignments: [
      {
        principalId: webApp.outputs.principalId
        roleDefinitionId: 'ba92f5b4-2d11-453d-a403-e96b0029c9fe'
      }
      {
        principalId: logicApp.outputs.principalId
        roleDefinitionId: '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1'
      }
    ]
  }
}

// These four account-scoped roles are required by the documented Logic Apps host-storage setup.
module runtimeStorageAccess 'modules/security/storage-access.bicep' = {
  name: 'runtime-storage-access-${environment}'
  dependsOn: [
    runtimeStorage
  ]
  params: {
    storageName: resourceNames.runtimeStorage
    assignRole: assignRole
    assignments: [for roleDefinitionId in [
      '17d1049b-9a84-46fb-8f53-869881c3d3ab'
      'b7e6dc6d-f1e8-4753-8033-0f276bb0955b'
      '974c5e8b-45b9-4653-ba55-5f855dd0fb88'
      '0a9a7e1f-b9d0-4cc4-a60d-0319b160aaa3'
    ]: {
      principalId: workflowsIdentity.properties.principalId
      roleDefinitionId: roleDefinitionId
    }]
  }
}

module foundryAccess 'modules/security/cognitive-services-access.bicep' = {
  name: 'foundry-access-${environment}'
  dependsOn: [
    foundry
  ]
  params: {
    accountName: resourceNames.foundry
    principalId: workflowsIdentity.properties.principalId
    roleDefinitionId: '5e0bd9bd-7b93-4f28-af87-19fc36ad61bd'
    assignRole: assignRole
  }
}

module contentUnderstandingAccess 'modules/security/cognitive-services-access.bicep' = {
  name: 'content-understanding-access-${environment}'
  dependsOn: [
    foundry
  ]
  params: {
    accountName: resourceNames.foundry
    principalId: workflowsIdentity.properties.principalId
    roleDefinitionId: '379c52cb-64de-498c-8b5b-c6170d6c49d4'
    assignRole: assignRole
  }
}

module documentIntelligenceAccess 'modules/security/cognitive-services-access.bicep' = {
  name: 'document-intelligence-access-${environment}'
  dependsOn: [
    documentIntelligence
  ]
  params: {
    accountName: resourceNames.documentIntelligence
    principalId: workflowsIdentity.properties.principalId
    roleDefinitionId: 'a97b65f3-24c7-4388-baec-2e87135dc908'
    assignRole: assignRole
  }
}

module keyVaultAccess 'modules/security/key-vault-access.bicep' = {
  name: 'key-vault-access-${environment}'
  dependsOn: [
    vault
  ]
  params: {
    assignRole: assignRole
    keyVaultName: resourceNames.keyVault
    principalId: logicApp.outputs.principalId
  }
}

module sql 'modules/sql/sql-database.bicep' = {
  name: 'sql-${environment}'
  params: {
    adminName: sqlAdminName
    adminObjectId: sqlAdminObjectId
    adminPrincipalType: sqlAdminPrincipalType
    backupRetentionDays: sqlBackupRetentionDays
    backupStorageRedundancy: sqlBackupStorageRedundancy
    collation: sqlDatabaseCollation
    databaseName: resourceNames.sqlDatabase
    location: location
    maxSizeBytes: sqlDatabaseMaxSizeBytes
    serverName: resourceNames.sqlServer
    skuName: sqlDatabaseSkuName
    skuTier: sqlDatabaseSkuTier
    tags: tags
    tenantId: tenantId
  }
}

var privateEndpointTargets = [
  {
    name: empty(webAppName) ? 'pep-${workload}-web-${environment}-${resourceToken}' : '${webAppName}-pe'
    privateLinkGroupIds: [
      'sites'
    ]
    targetResourceId: webApp.outputs.resourceId
    dnsZoneNames: ['privatelink.azurewebsites.net']
  }
  {
    name: empty(logicAppName) ? 'pep-${workload}-logic-${environment}-${resourceToken}' : '${logicAppName}-pe'
    privateLinkGroupIds: [
      'sites'
    ]
    targetResourceId: logicApp.outputs.resourceId
    dnsZoneNames: ['privatelink.azurewebsites.net']
  }
  {
    name: empty(runtimeStorageName) ? 'pep-${workload}-runtime-blob-${environment}-${resourceToken}' : '${runtimeStorageName}-blob-pe'
    privateLinkGroupIds: [
      'blob'
    ]
    targetResourceId: runtimeStorage.outputs.resourceId
    dnsZoneNames: ['privatelink.blob.core.windows.net']
  }
  {
    name: empty(runtimeStorageName) ? 'pep-${workload}-runtime-file-${environment}-${resourceToken}' : '${runtimeStorageName}-file-pe'
    privateLinkGroupIds: [
      'file'
    ]
    targetResourceId: runtimeStorage.outputs.resourceId
    dnsZoneNames: ['privatelink.file.core.windows.net']
  }
  {
    name: empty(runtimeStorageName) ? 'pep-${workload}-runtime-queue-${environment}-${resourceToken}' : '${runtimeStorageName}-queue-pe'
    privateLinkGroupIds: [
      'queue'
    ]
    targetResourceId: runtimeStorage.outputs.resourceId
    dnsZoneNames: ['privatelink.queue.core.windows.net']
  }
  {
    name: empty(runtimeStorageName) ? 'pep-${workload}-runtime-table-${environment}-${resourceToken}' : '${runtimeStorageName}-table-pe'
    privateLinkGroupIds: [
      'table'
    ]
    targetResourceId: runtimeStorage.outputs.resourceId
    dnsZoneNames: ['privatelink.table.core.windows.net']
  }
  {
    name: empty(invoiceStorageName) ? 'pep-${workload}-invoice-blob-${environment}-${resourceToken}' : '${invoiceStorageName}-blob-pe'
    privateLinkGroupIds: [
      'blob'
    ]
    targetResourceId: invoiceStorage.outputs.resourceId
    dnsZoneNames: ['privatelink.blob.core.windows.net']
  }
  {
    name: empty(keyVaultName) ? 'pep-${workload}-vault-${environment}-${resourceToken}' : '${keyVaultName}-pe'
    privateLinkGroupIds: [
      'vault'
    ]
    targetResourceId: vault.outputs.resourceId
    dnsZoneNames: ['privatelink.vaultcore.azure.net']
  }
  {
    name: empty(documentIntelligenceName) ? 'pep-${workload}-di-${environment}-${resourceToken}' : '${documentIntelligenceName}-pe'
    privateLinkGroupIds: [
      'account'
    ]
    targetResourceId: documentIntelligence.outputs.resourceId
    dnsZoneNames: ['privatelink.cognitiveservices.azure.com']
  }
  {
    name: empty(foundryName) ? 'pep-${workload}-foundry-${environment}-${resourceToken}' : '${take(foundryName, 61)}-pe'
    privateLinkGroupIds: [
      'account'
    ]
    targetResourceId: foundry.outputs.resourceId
    dnsZoneNames: [
      'privatelink.cognitiveservices.azure.com'
      'privatelink.openai.azure.com'
      'privatelink.services.ai.azure.com'
    ]
  }
  {
    name: 'pep-${workload}-monitor-${environment}-${resourceToken}'
    privateLinkGroupIds: [
      'azuremonitor'
    ]
    targetResourceId: monitoring.outputs.privateLinkScopeResourceId
    dnsZoneNames: [
      'privatelink.monitor.azure.com'
      'privatelink.oms.opinsights.azure.com'
      'privatelink.ods.opinsights.azure.com'
      'privatelink.agentsvc.azure-automation.net'
      'privatelink.blob.core.windows.net'
    ]
  }
  {
    name: empty(sqlServerName) ? 'pep-${workload}-sql-${environment}-${resourceToken}' : '${sqlServerName}-pe'
    privateLinkGroupIds: [
      'sqlServer'
    ]
    targetResourceId: sql.outputs.serverResourceId
    dnsZoneNames: ['privatelink.database.windows.net']
  }
]

var agentEndpointTargets = enableFoundryAgentServices ? [
  {
    name: 'pep-${workload}-agent-search-${environment}-${resourceToken}'
    privateLinkGroupIds: ['searchService']
    targetResourceId: agentSearch!.outputs.resourceId
    dnsZoneNames: ['privatelink.search.windows.net']
  }
  {
    name: 'pep-${workload}-agent-storage-${environment}-${resourceToken}'
    privateLinkGroupIds: ['blob']
    targetResourceId: agentStorage!.outputs.resourceId
    dnsZoneNames: ['privatelink.blob.core.windows.net']
  }
  {
    name: 'pep-${workload}-agent-cosmos-${environment}-${resourceToken}'
    privateLinkGroupIds: ['Sql']
    targetResourceId: agentCosmos!.outputs.resourceId
    dnsZoneNames: ['privatelink.documents.azure.com']
  }
] : []
var allEndpointTargets = concat(privateEndpointTargets, agentEndpointTargets)
var requiredPrivateDnsZoneNames = union([], flatten(map(allEndpointTargets, target => target.dnsZoneNames)))

module privateDns 'modules/networking/private-dns.bicep' = {
  name: 'private-dns-${environment}'
  params: {
    createZones: privateDnsMode == 'create'
    zoneNames: requiredPrivateDnsZoneNames
    virtualNetworkResourceId: applicationNetwork.outputs.resourceId
    tags: tags
  }
}
var resolvedPrivateDnsZoneIds = privateDnsMode == 'policy' ? {} : (privateDnsMode == 'existing' ? existingPrivateDnsZoneIds : privateDns.outputs.zoneIds)

module privateEndpoints 'modules/networking/private-endpoints.bicep' = {
  name: 'private-endpoints-${environment}'
  params: {
    location: location
    privateEndpointSubnetId: applicationNetwork.outputs.privateEndpointSubnetId
    targets: allEndpointTargets
    privateDnsZoneIds: resolvedPrivateDnsZoneIds
    tags: tags
  }
}

module agentServices 'modules/ai/agent-services.bicep' = if (enableFoundryAgentServices) {
  name: 'agent-services-${environment}'
  dependsOn: [
    privateEndpoints
  ]
  params: {
    accountName: resourceNames.foundry
    projectName: resourceNames.foundryProject
    storageResourceId: agentStorage!.outputs.resourceId
    searchResourceId: agentSearch!.outputs.resourceId
    cosmosResourceId: agentCosmos!.outputs.resourceId
    assignRole: assignRole
  }
}

output deploymentTarget object = {
  environment: environment
  resourceGroupName: resourceGroup().name
  subscriptionId: subscription().subscriptionId
  requestedResourceGroupName: targetResourceGroupName
  requestedSubscriptionId: targetSubscriptionId
}

output webAppResourceId string = webApp.outputs.resourceId
output virtualNetworkResourceId string = applicationNetwork.outputs.resourceId
output webIntegrationSubnetId string = applicationNetwork.outputs.webIntegrationSubnetId
output logicIntegrationSubnetId string = applicationNetwork.outputs.logicIntegrationSubnetId
output privateEndpointSubnetId string = applicationNetwork.outputs.privateEndpointSubnetId
output webAppOrigin string = 'https://${resourceNames.webApp}.azurewebsites.net'
output webAppPrincipalId string = webApp.outputs.principalId
output logicAppResourceId string = logicApp.outputs.resourceId
output logicAppOrigin string = 'https://${resourceNames.logicApp}.azurewebsites.net'
output logicAppPrincipalId string = logicApp.outputs.principalId
output workflowsIdentityResourceId string = workflowsIdentity.id
output workflowsIdentityPrincipalId string = workflowsIdentity.properties.principalId
output runtimeStorageResourceId string = runtimeStorage.outputs.resourceId
output workflowContentShareName string = runtimeStorage.outputs.workflowContentShareName
output invoiceStorageResourceId string = invoiceStorage.outputs.resourceId
output keyVaultResourceId string = vault.outputs.resourceId
output keyVaultRoleAssignmentId string = keyVaultAccess.outputs.roleAssignmentId
output logAnalyticsWorkspaceResourceId string = monitoring.outputs.workspaceResourceId
output applicationInsightsResourceId string = monitoring.outputs.appInsightsResourceId
output documentIntelligenceResourceId string = documentIntelligence.outputs.resourceId
output documentIntelligenceEndpoint string = documentIntelligence.outputs.endpoint
output foundryResourceId string = foundry.outputs.resourceId
output foundryProjectResourceId string = foundry.outputs.projectResourceId
output foundryEndpoint string = foundry.outputs.endpoint
output foundryInferenceEndpoint string = foundry.outputs.inferenceEndpoint
output foundryProjectEndpoint string = foundry.outputs.projectEndpoint
output contentUnderstandingModelDeployments object = {
  defaultCompletion: 'cu-gpt-5-6-luna'
  alternateCompletion: 'cu-gpt-6-1-sol'
  embedding: 'cu-text-embedding-3-large'
}
output contentUnderstandingModels object = {
  defaultCompletion: contentUnderstandingDefaultModelName
  alternateCompletion: contentUnderstandingAlternateModelName
  embedding: contentUnderstandingEmbeddingModelName
}
output privateEndpointResourceIds array = privateEndpoints.outputs.privateEndpointResourceIds
output resolvedResourceNames object = resourceNames
output resolvedPrivateEndpointNames array = map(allEndpointTargets, target => target.name)
output privateDnsConfiguration object = {
  mode: privateDnsMode
  zoneIds: resolvedPrivateDnsZoneIds
  requiredZoneNames: requiredPrivateDnsZoneNames
}
output configureContentUnderstandingDefaults bool = configureContentUnderstandingDefaults
output foundryAgentConfiguration object = {
  enabled: enableFoundryAgentServices
  subnetId: applicationNetwork.outputs.agentSubnetId
  storageResourceId: enableFoundryAgentServices ? agentStorage!.outputs.resourceId : ''
  searchResourceId: enableFoundryAgentServices ? agentSearch!.outputs.resourceId : ''
  cosmosResourceId: enableFoundryAgentServices ? agentCosmos!.outputs.resourceId : ''
  projectPrincipalId: enableFoundryAgentServices ? agentServices!.outputs.projectPrincipalId : ''
  capabilityHostResourceId: enableFoundryAgentServices ? agentServices!.outputs.capabilityHostResourceId : ''
}
output documentIntelligenceModelId string = documentIntelligenceModelId
output sqlServerResourceId string = sql.outputs.serverResourceId
output sqlDatabaseResourceId string = sql.outputs.databaseResourceId
output sqlServerFqdn string = sql.outputs.serverFqdn
output sqlDatabaseName string = sql.outputs.databaseName
output requiredRuntimeSettingNames object = {
  webApp: [
    'LOGIC_APP_BACKEND_URL'
  ]
  logicApp: [
    'AzureWebJobsStorage__credential'
    'AzureWebJobsStorage__managedIdentityResourceId'
    'AzureWebJobsStorage__blobServiceUri'
    'AzureWebJobsStorage__queueServiceUri'
    'AzureWebJobsStorage__tableServiceUri'
    'WEBSITE_CONTENTAZUREFILECONNECTIONSTRING'
    'WEBSITE_CONTENTSHARE'
    'APPLICATIONINSIGHTS_CONNECTION_STRING'
  ]
}
output deferredReadinessRequirements array = [
  'Application hosting changes and content deployment'
  'Database integration, settings, users/grants, and schema'
  'Application user authentication'
  'Workflow Service Plan content-share authentication without storage keys'
  'Application Insights telemetry settings'
  'Private DNS resolution, platform routing, and live connectivity validation'
]
output workflowStateRequirements object = {
  'Workflows.invoice-extractor-api-daily-report.FlowState': 'Disabled'
  'Workflows.invoice-extractor-ocr.FlowState': 'Disabled'
}
