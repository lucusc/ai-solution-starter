param location string
param tags object
param tenantId string
param serverName string
param databaseName string
param adminName string
param adminObjectId string
@allowed([
  'User'
  'Group'
])
param adminPrincipalType string
param skuName string
param skuTier string
param maxSizeBytes int
param backupStorageRedundancy string
param backupRetentionDays int
param collation string

// Entra-only authentication: no SQL login or password is created or accepted.
resource server 'Microsoft.Sql/servers@2023-08-01' = {
  name: serverName
  location: location
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    version: '12.0'
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Disabled'
    restrictOutboundNetworkAccess: 'Disabled'
    administrators: {
      administratorType: 'ActiveDirectory'
      azureADOnlyAuthentication: true
      login: adminName
      principalType: adminPrincipalType
      sid: adminObjectId
      tenantId: tenantId
    }
  }
  tags: tags
}

resource database 'Microsoft.Sql/servers/databases@2023-08-01' = {
  parent: server
  name: databaseName
  location: location
  sku: {
    name: skuName
    tier: skuTier
  }
  properties: {
    collation: collation
    maxSizeBytes: maxSizeBytes
    requestedBackupStorageRedundancy: backupStorageRedundancy
    zoneRedundant: false
  }
  tags: tags
}

resource shortTermRetention 'Microsoft.Sql/servers/databases/backupShortTermRetentionPolicies@2023-08-01' = {
  parent: database
  name: 'default'
  properties: {
    retentionDays: backupRetentionDays
  }
}

output serverResourceId string = server.id
output databaseResourceId string = database.id
output serverFqdn string = server.properties.fullyQualifiedDomainName
output databaseName string = database.name
