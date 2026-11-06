const { parameters: mappings } = require('./main.parameters.json');
const { requiredParameters, booleanParameters, validateParameters } = require('./validate-parameters.cjs');

const integerParameters = new Set([
  'keyVaultSoftDeleteRetentionDays',
  'storageSoftDeleteRetentionDays',
  'logRetentionDays',
  'foundryAgentSearchReplicaCount',
  'foundryAgentSearchPartitionCount',
  'foundryAgentCosmosTotalThroughputLimit',
  'foundryModelDeploymentCapacity',
  'sqlDatabaseMaxSizeBytes',
  'sqlBackupRetentionDays',
]);
function variableName(mapping) {
  const match = typeof mapping === 'string' && mapping.match(/^\$\{([A-Z][A-Z0-9_]*)\}$/);
  if (!match) {
    throw new Error('Infrastructure mapping must contain only direct environment variable references.');
  }
  return match[1];
}

function listAzdInputs() {
  const inputs = [{ variable: 'AZURE_ENV_NAME', parameter: null, required: true, type: 'string' }];
  for (const [name, mapping] of Object.entries(mappings)) {
    const values = typeof mapping.value === 'object' ? Object.entries(mapping.value) : [[null, mapping.value]];
    for (const [child, value] of values) {
      inputs.push({
        variable: variableName(value),
        parameter: child ? `${name}.${child}` : name,
        required: requiredParameters.has(name),
        type: booleanParameters.has(name) ? 'boolean'
          : integerParameters.has(name) ? 'integer'
          : name === 'invoiceContainerNames' ? 'array'
          : name === 'existingPrivateDnsZoneIds' ? 'object' : 'string',
      });
    }
  }
  return inputs;
}

function resolveValue(mapping, environment, required) {
  if (mapping && typeof mapping === 'object') {
    return Object.fromEntries(Object.entries(mapping).map(([name, value]) => [
      name, resolveValue(value, environment, true),
    ]));
  }
  const name = variableName(mapping);
  const value = environment[name];
  if (value === undefined && !required) {
    return undefined;
  }
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Required non-empty environment variable is missing: ${name}`);
  }
  if (value.includes('$')) {
    throw new Error(`Nested substitutions are not accepted: ${name}`);
  }
  return value;
}

function validateAzdEnvironment(environment) {
  if (typeof environment.AZURE_ENV_NAME !== 'string' || !environment.AZURE_ENV_NAME.trim()) {
    throw new Error('Required non-empty environment variable is missing: AZURE_ENV_NAME');
  }
  const parameters = {};
  for (const [name, mapping] of Object.entries(mappings)) {
    let value = resolveValue(mapping.value, environment, requiredParameters.has(name));
    if (value === undefined) {
      continue;
    }
    if (booleanParameters.has(name) || name === 'invoiceContainerNames'
      || name === 'existingPrivateDnsZoneIds' || integerParameters.has(name)) {
      try {
        value = JSON.parse(value);
      } catch {
        throw new Error(`Environment variable must contain valid JSON: ${variableName(mapping.value)}`);
      }
      if (booleanParameters.has(name) && typeof value !== 'boolean') {
        throw new Error(`Environment variable must be a boolean: ${variableName(mapping.value)}`);
      }
      if (integerParameters.has(name) && !Number.isSafeInteger(value)) {
        throw new Error(`Environment variable must be an integer: ${variableName(mapping.value)}`);
      }
      if (name === 'foundryModelDeploymentCapacity' && value < 1) {
        throw new Error(`Environment variable must be a positive integer: ${variableName(mapping.value)}`);
      }
    } else if (typeof value === 'string' && /["\\\u0000-\u001f]/.test(value)) {
      throw new Error(`Environment variable contains characters unsafe for azd JSON substitution: ${variableName(mapping.value)}`);
    }
    parameters[name] = { value };
  }
  validateParameters({ parameters }, {
    environment: environment.DEPLOYMENT_STAGE,
    subscription: environment.AZURE_SUBSCRIPTION_ID,
    resourceGroup: environment.AZURE_RESOURCE_GROUP,
  });
  return { parameters };
}

if (require.main === module) {
  try {
    if (process.argv.length === 3 && process.argv[2] === '--list') {
      console.log(JSON.stringify(listAzdInputs(), null, 2));
    } else if (process.argv.length === 2) {
      validateAzdEnvironment(process.env);
      console.log('Validated azd infrastructure environment. No files written, Azure access, or deployment performed.');
    } else {
      throw new Error('Usage: node infra/validate-azd-environment.cjs [--list]');
    }
  } catch (error) {
    console.error(`azd infrastructure validation failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { listAzdInputs, validateAzdEnvironment };