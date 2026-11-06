param storageName string
param assignRole bool
param assignments {
  principalId: string
  roleDefinitionId: string
}[]

resource account 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: storageName
}

resource access 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for assignment in assignments: if (assignRole) {
  name: guid(account.id, assignment.principalId, assignment.roleDefinitionId)
  scope: account
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', assignment.roleDefinitionId)
    principalId: assignment.principalId
    principalType: 'ServicePrincipal'
  }
}]
