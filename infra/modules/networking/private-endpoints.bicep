param location string
param privateEndpointSubnetId string
param tags object
param targets array
param privateDnsZoneIds object = {}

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

resource zoneGroups 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-01-01' = [for (target, index) in targets: if (!empty(privateDnsZoneIds)) {
  parent: endpoints[index]
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [for zoneName in target.dnsZoneNames: {
      name: replace(zoneName, '.', '-')
      properties: {
        privateDnsZoneId: privateDnsZoneIds[zoneName]
      }
    }]
  }
}]

output privateEndpointResourceIds array = [for (target, index) in targets: endpoints[index].id]
