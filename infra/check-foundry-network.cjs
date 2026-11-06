const { execFileSync } = require('node:child_process');
const { validateAgentSubnetPrefix, validateAgentSubnetName } = require('./validate-parameters.cjs');

function readAzure(args) {
  let output;
  try {
    output = execFileSync('az', [...args, '--output', 'json', '--only-show-errors'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000,
    });
  } catch {
    throw new Error(`Cannot read Azure configuration for ${args.slice(0, 3).join(' ')}. Check CLI authentication, explicit target, and Reader permissions.`);
  }
  try {
    return JSON.parse(output);
  } catch {
    throw new Error('Azure returned malformed configuration JSON.');
  }
}

function checkFoundryNetwork({ subscription, resourceGroup, accountName, agentSubnetId, location, read = readAzure }) {
  if (typeof subscription !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(subscription)
    || typeof resourceGroup !== 'string' || !/^[a-z0-9._()-]+$/i.test(resourceGroup)
    || typeof accountName !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/i.test(accountName)
    || typeof location !== 'string' || !/^[a-z0-9]+$/i.test(location)) {
    throw new Error('Explicit subscription, resource group, Foundry account name and planned location are required.');
  }
  const subnetMatch = typeof agentSubnetId === 'string'
    && agentSubnetId.match(/^(\/subscriptions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/resourceGroups\/[^/]+\/providers\/Microsoft\.Network\/virtualNetworks\/[^/]+)\/subnets\/[^/]+$/i);
  if (!subnetMatch) {
    throw new Error('An explicit full agent subnet resource ID is required.');
  }
  validateAgentSubnetName(agentSubnetId);
  const target = ['--subscription', subscription, '--resource-group', resourceGroup];
  const accounts = read(['cognitiveservices', 'account', 'list', ...target]);
  if (!Array.isArray(accounts)) {
    throw new Error('Azure returned an invalid Foundry account list.');
  }
  const account = accounts.find((item) => item.name?.toLowerCase() === accountName.toLowerCase());
  if (account) {
    const injections = account.properties?.networkInjections;
    if (account.kind !== 'AIServices' || !Array.isArray(injections)
      || !injections.some((injection) => injection.scenario === 'agent'
        && injection.subnetResourceId?.toLowerCase() === agentSubnetId.toLowerCase()
        && injection.useMicrosoftManagedNetwork === false)) {
      throw new Error('The existing Foundry account does not have the requested agent network injection. In-place conversion is not supported; use a fresh account after separately approved manual retirement.');
    }
  }
  const subnet = read(['network', 'vnet', 'subnet', 'show', '--ids', agentSubnetId, '--subscription', subscription]);
  const properties = subnet.properties ?? subnet;
  const range = validateAgentSubnetPrefix(properties.addressPrefix);
  if (range.end - range.start + 1 < 32
    || !properties.delegations?.some((delegation) => (delegation.properties ?? delegation).serviceName === 'Microsoft.App/environments')) {
    throw new Error('The existing agent subnet must be /27 or larger and delegated to Microsoft.App/environments.');
  }
  const vnet = read(['network', 'vnet', 'show', '--ids', subnetMatch[1], '--subscription', subscription]);
  if (typeof vnet.location !== 'string' || location.toLowerCase() !== vnet.location.toLowerCase()
    || (account && account.location?.toLowerCase() !== location.toLowerCase())) {
    throw new Error('Foundry and the agent VNet must be in the same region.');
  }
  return { accountExists: Boolean(account), subnetValidated: true };
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const names = ['--subscription', '--resource-group', '--account-name', '--agent-subnet-id', '--location'];
    const values = {};
    for (let index = 0; index < args.length; index += 2) {
      if (!names.includes(args[index]) || !args[index + 1] || Object.hasOwn(values, args[index])) {
        throw new Error('Usage: node infra/check-foundry-network.cjs --subscription <id> --resource-group <name> --account-name <name> --agent-subnet-id <id> --location <planned-region>');
      }
      values[args[index]] = args[index + 1];
    }
    const result = checkFoundryNetwork({
      subscription: values['--subscription'], resourceGroup: values['--resource-group'],
      accountName: values['--account-name'], agentSubnetId: values['--agent-subnet-id'],
      location: values['--location'],
    });
    console.log(`Read-only Foundry preflight passed. Account ${result.accountExists ? 'already has matching injection' : 'is absent'}; agent subnet is delegated. No resources changed. DNS, free IP capacity, backing resources and runtime still require validation.`);
  } catch (error) {
    console.error(`Foundry preflight failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { checkFoundryNetwork };
