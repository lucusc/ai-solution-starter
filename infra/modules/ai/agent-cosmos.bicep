param createResource bool
param existingResourceId string
param name string
param location string
param tags object
param serverless bool = true
@minValue(5000)
param totalThroughputLimit int = 5000

resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2025-04-15' = if (createResource) {
  name: name
  location: location
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    locations: [
      {
        locationName: location
        failoverPriority: 0
        isZoneRedundant: false
      }
    ]
    consistencyPolicy: {
      defaultConsistencyLevel: 'Session'
    }
    capabilities: serverless ? [{ name: 'EnableServerless' }] : []
    capacity: serverless ? null : {
      totalThroughputLimit: totalThroughputLimit
    }
    disableLocalAuth: true
    disableKeyBasedMetadataWriteAccess: true
    publicNetworkAccess: 'Disabled'
    networkAclBypass: 'None'
    minimalTlsVersion: 'Tls12'
  }
  tags: tags
}

output resourceId string = createResource ? cosmos.id : existingResourceId
