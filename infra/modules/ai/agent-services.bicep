param accountName string
param projectName string
param storageResourceId string
param searchResourceId string
param cosmosResourceId string
param assignRole bool

var storageParts = split(storageResourceId, '/')
var searchParts = split(searchResourceId, '/')
var cosmosParts = split(cosmosResourceId, '/')

resource account 'Microsoft.CognitiveServices/accounts@2025-06-01' existing = {
  name: accountName
}
resource project 'Microsoft.CognitiveServices/accounts/projects@2025-12-01' existing = {
  parent: account
  name: projectName
}
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: last(storageParts)
  scope: resourceGroup(storageParts[2], storageParts[4])
}
resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2025-04-15' existing = {
  name: last(cosmosParts)
  scope: resourceGroup(cosmosParts[2], cosmosParts[4])
}

module storageAccess '../security/storage-access.bicep' = {
  name: 'agent-storage-access'
  scope: resourceGroup(storageParts[2], storageParts[4])
  params: {
    storageName: storage.name
    assignRole: assignRole
    assignments: [for roleId in [
      'ba92f5b4-2d11-453d-a403-e96b0029c9fe'
      '17d1049b-9a84-46fb-8f53-869881c3d3ab'
    ]: {
      principalId: project.identity.principalId
      roleDefinitionId: roleId
    }]
  }
}
module searchAccess 'agent-search-access.bicep' = {
  name: 'agent-search-access'
  scope: resourceGroup(searchParts[2], searchParts[4])
  params: {
    name: last(searchParts)
    principalId: project.identity.principalId
    assignRole: assignRole
  }
}
module cosmosAccess 'agent-cosmos-access.bicep' = {
  name: 'agent-cosmos-access'
  scope: resourceGroup(cosmosParts[2], cosmosParts[4])
  params: {
    name: cosmos.name
    principalId: project.identity.principalId
    assignRole: assignRole
  }
}

resource cosmosConnection 'Microsoft.CognitiveServices/accounts/projects/connections@2025-12-01' = {
  parent: project
  name: cosmos.name
  dependsOn: [cosmosAccess]
  properties: {
    category: 'CosmosDB'
    target: cosmos.properties.documentEndpoint
    authType: 'AAD'
    metadata: {
      ApiType: 'Azure'
      ResourceId: cosmos.id
      location: cosmos.location
    }
  }
}
resource storageConnection 'Microsoft.CognitiveServices/accounts/projects/connections@2025-12-01' = {
  parent: project
  name: storage.name
  dependsOn: [storageAccess, cosmosConnection]
  properties: {
    category: 'AzureStorageAccount'
    target: storage.properties.primaryEndpoints.blob
    authType: 'AAD'
    metadata: {
      ApiType: 'Azure'
      ResourceId: storage.id
      location: storage.location
    }
  }
}
resource searchConnection 'Microsoft.CognitiveServices/accounts/projects/connections@2025-12-01' = {
  parent: project
  name: last(searchParts)
  dependsOn: [searchAccess, storageConnection]
  properties: {
    category: 'CognitiveSearch'
    target: 'https://${last(searchParts)}.search.windows.net/'
    authType: 'AAD'
    metadata: {
      ApiType: 'Azure'
      ResourceId: searchResourceId
    }
  }
}

// Network injection owns the account host; only the project host is declared here.
resource capabilityHost 'Microsoft.CognitiveServices/accounts/projects/capabilityHosts@2025-12-01' = {
  parent: project
  name: 'agent'
  properties: {
    threadStorageConnections: [cosmosConnection.name]
    storageConnections: [storageConnection.name]
    vectorStoreConnections: [searchConnection.name]
  }
}

// The capability-host flow uses the project's compact internal ID for container names.
#disable-next-line BCP053
var internalId = project.properties.internalId
var workspaceId = '${substring(internalId, 0, 8)}-${substring(internalId, 8, 4)}-${substring(internalId, 12, 4)}-${substring(internalId, 16, 4)}-${substring(internalId, 20, 12)}'

module cosmosDataAccess 'agent-cosmos-data-access.bicep' = {
  name: 'agent-cosmos-data-access'
  scope: resourceGroup(cosmosParts[2], cosmosParts[4])
  dependsOn: [capabilityHost]
  params: {
    name: cosmos.name
    principalId: project.identity.principalId
    assignRole: assignRole
  }
}
module storageDataAccess 'agent-storage-data-access.bicep' = {
  name: 'agent-storage-data-access'
  scope: resourceGroup(storageParts[2], storageParts[4])
  dependsOn: [capabilityHost]
  params: {
    name: storage.name
    workspaceId: workspaceId
    principalId: project.identity.principalId
    assignRole: assignRole
  }
}

output projectPrincipalId string = project.identity.principalId
output capabilityHostResourceId string = capabilityHost.id
