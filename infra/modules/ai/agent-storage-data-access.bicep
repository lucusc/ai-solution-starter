param name string
param workspaceId string
param principalId string
param assignRole bool

resource agentContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' existing = {
  name: '${name}/default/${workspaceId}-azureml-agent'
}

resource assignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (assignRole) {
  name: guid(agentContainer.id, principalId, 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b')
  scope: agentContainer
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b')
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}
