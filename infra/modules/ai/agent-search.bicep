param createResource bool
param existingResourceId string
param name string
param location string
param tags object
@allowed(['basic', 'standard', 'standard2', 'standard3'])
param sku string = 'basic'
@minValue(1)
@maxValue(12)
param replicaCount int = 1
@minValue(1)
@maxValue(12)
param partitionCount int = 1

resource search 'Microsoft.Search/searchServices@2025-05-01' = if (createResource) {
  name: name
  location: location
  identity: {
    type: 'SystemAssigned'
  }
  sku: {
    name: sku
  }
  properties: {
    replicaCount: replicaCount
    partitionCount: partitionCount
    hostingMode: 'Default'
    publicNetworkAccess: 'disabled'
    disableLocalAuth: true
  }
  tags: tags
}

output resourceId string = createResource ? search.id : existingResourceId
