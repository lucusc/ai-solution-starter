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

  [ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')]
  [string]$SubscriptionId,

  [switch]$Apply
)

$ErrorActionPreference = 'Stop'
if ($Endpoint.Scheme -ne 'https' -or
  $Endpoint.Host -notlike '*.services.ai.azure.com' -or
  $Endpoint.UserInfo -or
  $Endpoint.Query -or
  $Endpoint.Fragment -or
  $Endpoint.AbsolutePath -notin @('', '/')) {
  throw 'Endpoint must be the HTTPS root endpoint of the provisioned Foundry account.'
}
$modelNames = @($DefaultCompletionModelName, $AlternateCompletionModelName, $EmbeddingModelName)
if (($modelNames | Select-Object -Unique).Count -ne 3 -or
  @($modelNames | Where-Object { $_ -like 'prebuilt-analyzer-*' }).Count -gt 0) {
  throw 'Content Understanding model names must be distinct and must not replace prebuilt aliases.'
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
  if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
    throw 'Azure CLI is required to apply Content Understanding defaults.'
  }

  function Invoke-DefaultsRequest {
    param([string]$Method, [string]$Payload)
    $azArguments = @(
      'rest', '--method', $Method, '--url', $requestUri,
      '--resource', 'https://cognitiveservices.azure.com/',
      '--only-show-errors', '--output', 'json'
    )
    if ($SubscriptionId) {
      $azArguments += @('--subscription', $SubscriptionId)
    }
    if ($Payload) {
      $azArguments += @('--headers', 'Content-Type=application/json', '--body', $Payload)
    }
    for ($attempt = 0; $attempt -lt 5; $attempt++) {
      # Capture CLI output rather than exposing service errors or authentication details.
      $previousPreference = $ErrorActionPreference
      try {
        $ErrorActionPreference = 'Continue'
        $response = @(& az @azArguments 2>&1)
        $exitCode = $LASTEXITCODE
      } finally {
        $ErrorActionPreference = $previousPreference
      }
      $text = ($response | ForEach-Object { "$_" }) -join "`n"
      if ($exitCode -eq 0) {
        if ($Method -eq 'patch') { return }
        try {
          $result = ConvertFrom-Json -InputObject $text -AsHashtable -ErrorAction Stop
        } catch {
          throw "CU_DEFAULTS_MALFORMED_RESPONSE: Content Understanding defaults $Method returned malformed JSON."
        }
        if ($result -isnot [System.Collections.IDictionary] -or
          $result.modelDeployments -isnot [System.Collections.IDictionary]) {
          throw "CU_DEFAULTS_MALFORMED_RESPONSE: Content Understanding defaults $Method returned a malformed modelDeployments object."
        }
        foreach ($value in $result.modelDeployments.Values) {
          if ($value -isnot [string] -or -not $value) {
            throw "CU_DEFAULTS_MALFORMED_RESPONSE: Content Understanding defaults $Method returned a malformed modelDeployments entry."
          }
        }
        return $result.modelDeployments
      }
      $status = 'unknown'
      if ($text -match '(?i)(?:status(?:\s+code)?\s*[:=]?\s*|HTTP\s+|\()(?<status>400|401|403|404|408|409|429|500|502|503|504)\b') {
        $status = $Matches.status
      } elseif ($text -match '(?i)Forbidden') { $status = '403'
      } elseif ($text -match '(?i)Unauthorized') { $status = '401'
      } elseif ($text -match '(?i)TooManyRequests') { $status = '429'
      } elseif ($text -match '(?i)ServiceUnavailable') { $status = '503'
      } elseif ($text -match '(?i)InternalServerError') { $status = '500'
      } elseif ($text -match '(?i)BadGateway') { $status = '502'
      } elseif ($text -match '(?i)GatewayTimeout') { $status = '504'
      } elseif ($text -match '(?i)RequestTimeout') { $status = '408'
      } elseif ($text -match '(?i)ResourceNotFound|NotFound') { $status = '404' }
      if ($status -notin @('404', '408', '429', '500', '502', '503', '504') -or $attempt -eq 4) {
        throw "Content Understanding defaults $Method failed (HTTP $status; Azure CLI exit $exitCode). Verify readiness, permissions and support for the deployed models and API 2026-06-01-preview."
      }
      Start-Sleep -Seconds ([math]::Pow(2, $attempt + 1))
    }
  }

  $current = Invoke-DefaultsRequest -Method 'get'
  $changed = $false
  foreach ($key in $modelDeployments.Keys) {
    if (-not $current.Contains($key) -or $current[$key] -cne $modelDeployments[$key]) {
      $changed = $true
    }
    $current[$key] = $modelDeployments[$key]
  }
  if (-not $changed) {
    Write-Output 'Content Understanding defaults already match. No PATCH was sent.'
    return
  }
  $body = @{ modelDeployments = $current } | ConvertTo-Json -Depth 4 -Compress
  # Azure CLI's Windows .cmd shim does not reliably preserve inline JSON quotes.
  $bodyFile = Join-Path (Get-Location).Path ".cu-defaults-$([guid]::NewGuid().ToString('N')).json"
  try {
    [System.IO.File]::WriteAllText($bodyFile, $body, [System.Text.UTF8Encoding]::new($false))
    Invoke-DefaultsRequest -Method 'patch' -Payload "@$bodyFile"
  } finally {
    Remove-Item -LiteralPath $bodyFile -Force -ErrorAction SilentlyContinue
  }
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    $actual = Invoke-DefaultsRequest -Method 'get'
    $mismatches = @($modelDeployments.Keys | Where-Object {
      -not $actual.Contains($_) -or $actual[$_] -cne $modelDeployments[$_]
    })
    if ($mismatches.Count -eq 0) {
      Write-Output 'Content Understanding defaults applied and verified; unrelated model deployments preserved.'
      return
    }
    if ($attempt -lt 4) {
      Start-Sleep -Seconds ([math]::Pow(2, $attempt + 1))
    }
  }
  throw 'CU_DEFAULTS_READBACK_MISMATCH: Content Understanding defaults PATCH completed but readback did not match the owned entries after bounded readiness retries.'
}
