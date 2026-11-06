param name string
param principalId string
param assignRole bool

resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2025-04-15' existing = {
  name: name
}

resource assignment 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2025-04-15' = if (assignRole) {
  parent: cosmos
  name: guid(cosmos.id, principalId, 'enterprise_memory')
  properties: {
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002'
    principalId: principalId
    scope: '${cosmos.id}/dbs/enterprise_memory'
  }
}
