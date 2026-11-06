[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
  [Parameter(Mandatory)]
  [uri]$Endpoint,

  [ValidatePattern('^[a-z0-9][a-z0-9.-]{0,127}$')]
  [string]$DefaultCompletionModelName = 'gpt-5.6-luna',

  [ValidatePattern('^[a-z0-9][a-z0-9.-]{0,127}$')]
  [string]$AlternateCompletionModelName = 'gpt-6.1-sol',

  [ValidatePattern('^[a-z0-9][a-z0-9.-]{0,127}$')]
  [string]$EmbeddingModelName = 'text-embedding-3-large',

  [ValidatePattern('^[a-zA-Z0-9-]{1,64}$')]
  [string]$DefaultCompletionDeploymentName = 'cu-gpt-5-6-luna',

  [ValidatePattern('^[a-zA-Z0-9-]{1,64}$')]
  [string]$AlternateCompletionDeploymentName = 'cu-gpt-6-1-sol',

  [ValidatePattern('^[a-zA-Z0-9-]{1,64}$')]
  [string]$EmbeddingDeploymentName = 'cu-text-embedding-3-large',

  [switch]$Apply
)

if ($Endpoint.Scheme -ne 'https' -or
  $Endpoint.Host -notlike '*.services.ai.azure.com' -or
  $Endpoint.UserInfo -or
  $Endpoint.Query -or
  $Endpoint.Fragment -or
  $Endpoint.AbsolutePath -notin @('', '/')) {
  throw 'Endpoint must be the HTTPS root endpoint of the provisioned Foundry account.'
}
if ($DefaultCompletionModelName -eq $AlternateCompletionModelName) {
  throw 'Default and alternate completion model names must be distinct.'
}
$deploymentNames = @(
  $DefaultCompletionDeploymentName
  $AlternateCompletionDeploymentName
  $EmbeddingDeploymentName
)
if (($deploymentNames | Select-Object -Unique).Count -ne $deploymentNames.Count) {
  throw 'Content Understanding deployment names must be distinct.'
}

$modelDeployments = [ordered]@{}
$modelDeployments[$DefaultCompletionModelName] = $DefaultCompletionDeploymentName
$modelDeployments[$AlternateCompletionModelName] = $AlternateCompletionDeploymentName
$modelDeployments[$EmbeddingModelName] = $EmbeddingDeploymentName
$modelDeployments['prebuilt-analyzer-completion'] = $DefaultCompletionDeploymentName
$modelDeployments['prebuilt-analyzer-completion-mini'] = $DefaultCompletionDeploymentName
$modelDeployments['prebuilt-analyzer-embedding'] = $EmbeddingDeploymentName
$body = [ordered]@{ modelDeployments = $modelDeployments } | ConvertTo-Json -Depth 4 -Compress
$requestUri = '{0}/contentunderstanding/defaults?api-version=2026-06-01-preview' -f $Endpoint.GetLeftPart([System.UriPartial]::Authority)

if (-not $Apply) {
  Write-Output 'Preview only. No Azure request was sent. Pass -Apply to set Content Understanding model defaults.'
  Write-Output $body
  return
}

if ($PSCmdlet.ShouldProcess($requestUri, 'Set Content Understanding model defaults')) {
  $azArguments = @(
    'rest',
    '--method', 'patch',
    '--url', $requestUri,
    '--resource', 'https://cognitiveservices.azure.com/',
    '--headers', 'Content-Type=application/json',
    '--body', $body
  )
  & az @azArguments
  if ($LASTEXITCODE -ne 0) {
    throw "Content Understanding defaults request failed with Azure CLI exit code $LASTEXITCODE."
  }
}
