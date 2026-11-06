const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { validateParameters } = require('./validate-parameters.cjs');

const repositoryRoot = path.resolve(__dirname, '..');
const azdParametersPath = path.join(__dirname, 'main.parameters.json');

function parseArguments(argv) {
  const values = {};
  const allowed = new Set(['--environment', '--subscription', '--resource-group', '--parameters']);

  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!allowed.has(key) || !value || Object.hasOwn(values, key)) {
      throw new Error('Usage: node infra/prepare-azd-parameters.cjs --environment dev|prd --subscription <id> --resource-group <name> --parameters <file>');
    }
    values[key] = value;
  }

  if (Object.keys(values).length !== allowed.size) {
    throw new Error('All four arguments are required: --environment, --subscription, --resource-group, and --parameters.');
  }
  return values;
}

function getAzdValue(name) {
  let value;
  try {
    value = execFileSync('azd', ['env', 'get-value', name], {
      cwd: repositoryRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    throw new Error(`Cannot read ${name} from the selected AZD environment. Select the intended environment and set all required AZD values first.`);
  }
  if (!value) {
    throw new Error(`The selected AZD environment has no value for ${name}.`);
  }
  return value;
}

function prepareAzdParameters({
  parameterPath,
  environment,
  subscription,
  resourceGroup,
  azdValues,
  outputPath = azdParametersPath,
}) {
  const resolvedParameterPath = path.resolve(parameterPath);
  const resolvedOutputPath = path.resolve(outputPath);
  if (resolvedParameterPath === resolvedOutputPath) {
    throw new Error('The protected parameter source cannot be the AZD output file.');
  }

  let document;
  try {
    document = JSON.parse(fs.readFileSync(resolvedParameterPath, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read valid parameter JSON at ${resolvedParameterPath}: ${error.message}`);
  }

  const target = validateParameters(document, { environment, subscription, resourceGroup });
  const expectedAzdValues = {
    AZURE_ENV_NAME: target.environment,
    AZURE_SUBSCRIPTION_ID: target.subscriptionId,
    AZURE_RESOURCE_GROUP: target.resourceGroupName,
    AZURE_LOCATION: document.parameters.location.value,
  };
  for (const [name, expected] of Object.entries(expectedAzdValues)) {
    if (azdValues[name] !== expected) {
      throw new Error(`Selected AZD environment ${name} does not match the validated Bicep parameters.`);
    }
  }

  try {
    fs.copyFileSync(resolvedParameterPath, resolvedOutputPath, fs.constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code === 'EEXIST') {
      throw new Error(`AZD parameter output already exists at ${resolvedOutputPath}; inspect and remove that exact file before preparing another deployment.`);
    }
    throw new Error(`Cannot create AZD parameter output at ${resolvedOutputPath}: ${error.message}`);
  }

  return target;
}

if (require.main === module) {
  try {
    const args = parseArguments(process.argv.slice(2));
    const azdValues = Object.fromEntries(
      ['AZURE_ENV_NAME', 'AZURE_SUBSCRIPTION_ID', 'AZURE_RESOURCE_GROUP', 'AZURE_LOCATION']
        .map((name) => [name, getAzdValue(name)]),
    );
    const target = prepareAzdParameters({
      parameterPath: args['--parameters'],
      environment: args['--environment'],
      subscription: args['--subscription'],
      resourceGroup: args['--resource-group'],
      azdValues,
    });
    console.log(`Prepared AZD Bicep parameters for ${target.environment}. No Azure access or deployment was performed.`);
  } catch (error) {
    console.error(`AZD parameter preparation failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { prepareAzdParameters };
