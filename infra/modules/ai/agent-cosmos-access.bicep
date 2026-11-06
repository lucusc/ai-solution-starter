param name string
param principalId string
param assignRole bool

resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2025-04-15' existing = {
  name: name
}

resource assignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (assignRole) {
  name: guid(cosmos.id, principalId, '230815da-be43-4aae-9cb4-875f7bd000aa')
  scope: cosmos
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '230815da-be43-4aae-9cb4-875f7bd000aa')
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}
