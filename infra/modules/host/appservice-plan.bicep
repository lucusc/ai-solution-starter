param kind string
param location string
param planName string
param reserved bool
param skuName string
param tags object

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: planName
  location: location
  kind: kind
  sku: {
    name: skuName
    capacity: 1
  }
  properties: {
    reserved: reserved
  }
  tags: tags
}

output planResourceId string = plan.id
