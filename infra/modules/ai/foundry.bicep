param baseName string
param resourceToken string
param foundryName string
param foundryProjectName string
param location string
param skuName string
param tags object
param agentSubnetResourceId string = ''

// Upstream ties private access to DNS zone groups; the pinned copy keeps DNS policy-owned.
module foundry 'vendor/ai-foundry/main.bicep' = {
  name: 'foundry-${baseName}'
  params: {
    baseName: baseName
    baseUniqueName: take(resourceToken, 5)
    location: location
    tags: tags
    enableTelemetry: false
    includeAssociatedResources: false
    agentSubnetResourceId: empty(agentSubnetResourceId) ? null : agentSubnetResourceId
    aiModelDeployments: []
    aiFoundryConfiguration: {
      accountName: foundryName
      sku: skuName
      disableLocalAuth: true
      allowProjectManagement: true
      createCapabilityHosts: false
      project: {
        name: foundryProjectName
        displayName: foundryProjectName
        desc: 'Invoice review AI project.'
      }
    }
  }
}

output resourceId string = resourceId('Microsoft.CognitiveServices/accounts', foundry.outputs.aiServicesName)
output projectResourceId string = resourceId('Microsoft.CognitiveServices/accounts/projects', foundry.outputs.aiServicesName, foundry.outputs.aiProjectName)
output endpoint string = 'https://${foundry.outputs.aiServicesName}.services.ai.azure.com/'
output inferenceEndpoint string = 'https://${foundry.outputs.aiServicesName}.openai.azure.com/openai/v1/'
output projectEndpoint string = 'https://${foundry.outputs.aiServicesName}.services.ai.azure.com/api/projects/${foundry.outputs.aiProjectName}'
