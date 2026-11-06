param location string
param privateEndpointSubnetId string
param tags object
param targets array

resource endpoints 'Microsoft.Network/privateEndpoints@2024-01-01' = [for target in targets: {
  name: target.name
  location: location
  properties: {
    subnet: {
      id: privateEndpointSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: '${target.name}-connection'
        properties: {
          privateLinkServiceId: target.targetResourceId
          groupIds: target.privateLinkGroupIds
          requestMessage: 'Private endpoint for the approved RPA invoice application environment.'
        }
      }
    ]
  }
  tags: tags
}]

output privateEndpointResourceIds array = [for (target, index) in targets: endpoints[index].id]
