param location string
param name string
param tags object
param useExistingNetwork bool
param existingVirtualNetworkResourceId string
param existingWebIntegrationSubnetId string
param existingLogicIntegrationSubnetId string
param existingPrivateEndpointSubnetId string
param addressPrefix string
param webIntegrationSubnetPrefix string
param logicIntegrationSubnetPrefix string
param privateEndpointSubnetPrefix string
param enableFoundryAgentServices bool = false
param agentSubnetPrefix string = '10.0.4.0/24'
param existingAgentSubnetId string = ''

resource vnet 'Microsoft.Network/virtualNetworks@2024-01-01' = if (!useExistingNetwork) {
  name: name
  location: location
  tags: tags
  properties: {
    addressSpace: {
      addressPrefixes: [
        addressPrefix
      ]
    }
    subnets: concat([
      {
        name: 'app-int-subnet'
        properties: {
          addressPrefix: webIntegrationSubnetPrefix
          delegations: [
            {
              name: 'app-service'
              properties: {
                serviceName: 'Microsoft.Web/serverFarms'
              }
            }
          ]
        }
      }
      {
        name: 'logic-int-subnet'
        properties: {
          addressPrefix: logicIntegrationSubnetPrefix
          delegations: [
            {
              name: 'app-service'
              properties: {
                serviceName: 'Microsoft.Web/serverFarms'
              }
            }
          ]
        }
      }
      {
        name: 'backend-subnet'
        properties: {
          addressPrefix: privateEndpointSubnetPrefix
          privateEndpointNetworkPolicies: 'Disabled'
        }
      }
    ], enableFoundryAgentServices ? [
      {
        name: 'agent-subnet'
        properties: {
          addressPrefix: agentSubnetPrefix
          delegations: [
            {
              name: 'foundry-agents'
              properties: {
                serviceName: 'Microsoft.App/environments'
              }
            }
          ]
        }
      }
    ] : [])
  }
}

output resourceId string = useExistingNetwork ? existingVirtualNetworkResourceId : vnet.id
output webIntegrationSubnetId string = useExistingNetwork ? existingWebIntegrationSubnetId : '${vnet.id}/subnets/app-int-subnet'
output logicIntegrationSubnetId string = useExistingNetwork ? existingLogicIntegrationSubnetId : '${vnet.id}/subnets/logic-int-subnet'
output privateEndpointSubnetId string = useExistingNetwork ? existingPrivateEndpointSubnetId : '${vnet.id}/subnets/backend-subnet'
output agentSubnetId string = !enableFoundryAgentServices ? '' : (useExistingNetwork ? existingAgentSubnetId : '${vnet.id}/subnets/agent-subnet')
