# Infrastructure deployment

## Before provisioning

- Use an existing, approved resource group for a new environment.
- Obtain owner approval for region, service names/SKUs, cost, VNet address ranges,
  platform connectivity and the selected private DNS mode,
  SQL administration, monitoring access, and AI models/quota.
- Install Azure Developer CLI (`azd`), Azure CLI with Bicep, and Node.js.
  Windows hooks also require PowerShell 7+. Linux and macOS hooks use `sh`
  and require PowerShell only when Content Understanding defaults automation is enabled.
- This project provisions infrastructure, identities, optional role assignments,
  and the non-secret runtime/service settings described below. It does not
  deploy app/workflow content, secrets, application authentication, or SQL
  schema/data.
- Do not target existing application resources, shared Logic Apps, or shared plans.

## 1. Configure an azd environment

Run from the repository root. Unless labeled otherwise, the commands below
work in both Bash on Linux/macOS and PowerShell on Windows. Create an
environment once:

```powershell
azd env new dev --subscription '<approved-subscription-id>' --location '<approved-region>'
azd env set DEPLOYMENT_STAGE dev
azd env set AZURE_TENANT_ID '<approved-tenant-id>'
azd env set AZURE_RESOURCE_GROUP '<approved-existing-resource-group>'
```

`DEPLOYMENT_STAGE` must be `dev` or `prd`. `azd env new` sets the subscription
and location; use their approved values.

For later sessions, select it:

```powershell
azd env select dev
```

Set every required infrastructure input below to an owner-approved value.
Invoice storage uses the standard containers `invoices`, `raw-json`,
`reviewed-json`, `approved-json`, `completed-invoices`, `failed-invoices`, and
`errors`. The first entry is the upload container used by both apps and must
not be `instructions`; azd input validation rejects that collision.
The `instructions` container is also created for workflow prompt assets.
To override the invoice list, set optional `INFRA_INVOICE_CONTAINER_NAMES`
to a JSON array, for example `'["invoices","raw-json"]'`; `instructions`
is still included and duplicate names are removed. Existing network
resource IDs are required only when opting into existing-network mode. Private
DNS defaults to policy-owned; see [private DNS modes](#private-dns-modes).

| Purpose | Required variables |
| --- | --- |
| AI/OCR | `INFRA_DOCUMENT_INTELLIGENCE_MODEL_ID` |
| SQL | `INFRA_SQL_ADMIN_NAME`, `INFRA_SQL_ADMIN_OBJECT_ID` |

Set each required value with:

```powershell
azd env set <VARIABLE> '<approved-value>'
```

List all required and optional inputs, their types, and parameter mappings:

```powershell
node ./infra/validate-azd-environment.cjs --list
```

Optional `INFRA_*` overrides should be left unset unless approved. Keep existing
name overrides; changing or removing one may create replacement resources.
Do not store credentials, signatures, keys, or connection strings in azd inputs.

### Managed identities and optional role assignments

Bicep parameter `assignRole` defaults to `true`. Its optional azd override,
`INFRA_ASSIGN_ROLE`, accepts exactly `true` or `false`. To skip creating all
the application role assignments below:

```powershell
azd env set INFRA_ASSIGN_ROLE false
```

Set it to `true` to enable assignment creation again. These commands only
change local settings; a separately approved provisioning run applies them.
When disabled, identities and settings are still created, but access must be
granted separately by an authorized administrator. `keyVaultRoleAssignmentId`
is an empty string. Existing assignments are not removed by incremental
deployment. The SQL Entra administrator configuration is unchanged.
This toggle does not verify deployment permissions or guarantee that azd's
role-permission warning disappears.

| Caller identity | Resource scope | Role |
| --- | --- | --- |
| Web app system-assigned identity | Invoice storage account | Storage Blob Data Contributor |
| Logic App system-assigned identity | Invoice storage account | Storage Blob Data Reader |
| Logic App system-assigned identity | Application Key Vault | Key Vault Secrets User |
| Workflow user-assigned identity | Runtime storage account | Storage Account Contributor, Storage Blob Data Owner, Storage Queue Data Contributor, Storage Table Data Contributor |
| Workflow user-assigned identity | Foundry account | Cognitive Services OpenAI User, Cognitive Services Content Understanding Reader |
| Workflow user-assigned identity | Document Intelligence account | Cognitive Services User |

The workflow identity is created as
`id-<workload>-workflow-<stage>-<resource-token>` and attached to the Logic App
alongside its system identity. Outputs `workflowsIdentityResourceId` and
`workflowsIdentityPrincipalId` identify it. The Blob connector uses the system
identity; the runtime host and AI HTTP calls select the user-assigned identity.
No SQL grants, registry permissions, deployer permissions, or web app AI
permissions are added. The separate Foundry project identity receives agent
backing-resource grants when agents and `assignRole` are enabled; see
[private standard agents](#private-standard-agents).

The four runtime-storage roles follow Microsoft's
[Logic Apps host-storage identity setup](https://learn.microsoft.com/azure/logic-apps/create-single-tenant-workflows-azure-portal#set-up-managed-identity-access-to-your-storage-account).
Storage Account Contributor is a management role that includes access to account
keys, not just data access. It is restricted to the dedicated runtime account.
The template does not retrieve keys or configure a key-based runtime connection.

### Applied runtime settings and remaining release blockers

The web app receives production-mode and invoice-storage settings from the
backend's [runtime contract](../app/backend/backend/config.py), plus
`LOGIC_APP_BACKEND_URL`. Its existing Node.js hosting configuration is unchanged;
the checked-in Python application still needs the separately approved hosting
change. No database settings or user authentication are configured.

The Logic App receives:

- `APP_KIND=workflowApp`, `FUNCTIONS_EXTENSION_VERSION=~4`, and
  `FUNCTIONS_WORKER_RUNTIME=dotnet`.
- `AzureWebJobsStorage__credential=managedIdentity`,
  `AzureWebJobsStorage__managedIdentityResourceId`, and the account's
  `__blobServiceUri`, `__queueServiceUri`, and `__tableServiceUri` settings.
  Runtime scale monitoring is enabled, as required for this identity setup on
  the Workflow Service Plan.
- `WORKFLOWS_IDENTITY_RESOURCE_ID`, invoice Blob account/endpoint and upload
  container settings, and the instruction-container settings used by
  [workflow parameters](../app/agent/workflows/azure.parameters.json).
  Instruction blob names are `system.md` and `processing.md`; their content is
  not uploaded by provisioning.
- `AZURE_FOUNDRY_INFERENCE_ENDPOINT`, the account's OpenAI-compatible
  `/openai/v1/` URL, and `AZURE_FOUNDRY_DEPLOYMENT_NAME=cu-gpt-5-6-luna`.
  The service endpoint and project endpoint are not interchangeable with this
  inference endpoint. The deployed workflow must explicitly select the workflow
  user-assigned identity for its AI calls.
- Preparation settings `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT` and
  `AZURE_DOCUMENT_INTELLIGENCE_MODEL_ID`. The checked-in workflow does not
  consume these Document Intelligence settings or automatically
  fall back to those services.
- Disabled flow-state settings for `invoice-extractor-api-daily-report` and
  `invoice-extractor-ocr`, preserving the existing release restrictions.

These settings are template-owned. Include any future application settings in
the deployment configuration before reprovisioning; do not assume manually
added settings will be preserved.

**This is infrastructure preparation, not a runnable application release.**
The Workflow Service Plan still has a separate Azure Files content-share
authentication requirement. Microsoft's guidance does not support disabling
storage-account key access for this hosting option. `AzureWebJobsStorage`
managed identity does not make the Azure Files mount identity-based.
No `WEBSITE_CONTENTAZUREFILECONNECTIONSTRING` or storage key is supplied;
`WEBSITE_CONTENTSHARE` and the content-mount configuration remain deferred.
The template must not be presented as a fully identity-only runnable Logic App.
Keep runtime storage's existing shared-key policy unchanged until a supported,
approved content-hosting decision is made.

Content deployment, application hosting changes, database integration,
Entra user authentication, SDK telemetry settings, and live private-connectivity
checks remain separate release requirements. The existing
[azd guards](../azure.yaml) continue to block application deployment.
The backend expects a trusted authenticated user header; do not publish it
without configuring the appropriate authentication boundary or enable its
local-auth bypass in production. No app registration is created.
`deferredReadinessRequirements` reports these boundaries in deployment outputs.

### SQL administrator

The SQL server uses Microsoft Entra-only authentication and private access.
`INFRA_SQL_ADMIN_NAME` is the administrator's user principal name (usually an
email address) or security group name. `INFRA_SQL_ADMIN_OBJECT_ID` is that
user's or group's Entra Object ID in `AZURE_TENANT_ID`, not an application ID.
These inputs reference an existing identity; provisioning does not create users
or groups or initialize database permissions.

Optional `INFRA_SQL_ADMIN_PRINCIPAL_TYPE` accepts exactly `User` or `Group`;
it defaults to `Group`. A security group is recommended for ongoing administration.
For an approved individual development administrator, configure:

```powershell
azd env set INFRA_SQL_ADMIN_NAME '<approved-user-principal-name>'
azd env set INFRA_SQL_ADMIN_OBJECT_ID '<approved-user-object-id>'
azd env set INFRA_SQL_ADMIN_PRINCIPAL_TYPE User
```

To use a security group, supply its name and Object ID and set the type to `Group`
(or leave it unset). Both types are supported for dev and prd; using a user does
not bypass owner approval. An administrator can later be changed to an approved
group without recreating the server, subject to a reviewed Azure change.

The former `INFRA_SQL_ADMIN_GROUP_NAME` and `INFRA_SQL_ADMIN_GROUP_OBJECT_ID`
variables are no longer consumed. Copy their approved values to the new neutral
names before removing the old variables. Direct parameter files likewise must
rename `sqlAdminGroupName`/`sqlAdminGroupObjectId` to
`sqlAdminName`/`sqlAdminObjectId`; retired parameter names are rejected.
Operator-owned azd environments and local parameter files are not automatically
modified. Keep resource-name overrides unchanged.

### Application networking

By default, deployment creates a dedicated application VNet and four subnets in
the selected resource group and region. Names and subnet IDs are derived
internally. To use an existing network instead, supply the full resource IDs
for an existing VNet and its integration/endpoint subnets, plus a dedicated agent
subnet when agents are enabled. The mode is inferred when
`INFRA_EXISTING_VIRTUAL_NETWORK_RESOURCE_ID` is set; no separate toggle is needed:

| Purpose | Existing-network input |
| --- | --- |
| VNet | `INFRA_EXISTING_VIRTUAL_NETWORK_RESOURCE_ID` |
| Web integration subnet | `INFRA_WEB_INTEGRATION_SUBNET_ID` |
| Logic App integration subnet | `INFRA_LOGIC_INTEGRATION_SUBNET_ID` |
| Private endpoint subnet | `INFRA_PRIVATE_ENDPOINT_SUBNET_ID` |
| Foundry agent subnet | `INFRA_AGENT_SUBNET_ID` (required with agents enabled) |

When existing-network mode is enabled, the template does not create or modify
the VNet or subnets. All subnet IDs must refer to the supplied VNet and be distinct. The
web and Logic App integration subnets must be in the app resources' region and
delegated to `Microsoft.Web/serverFarms`; the private endpoint subnet must have
private endpoint network policies disabled and enough free addresses for the
multi-IP endpoints. The agent subnet must be delegated to
`Microsoft.App/environments`, exclusive to this Foundry account, and `/27` or
larger, with a subnet name of at most 63 UTF-8 bytes. Obtain confirmation from the network owner that these settings,
subscription/tenant compatibility, permissions, routing, firewall rules, and
private DNS policy coverage are appropriate. Offline validation checks the
resource ID format and that the subnet IDs are children of the supplied
VNet; it cannot inspect or verify the actual Azure resources or their
configuration.

For deployments that create a new VNet, the defaults follow the
[reference architecture](../docs/ref-architecture-network.html):

| Resource | Default | Optional azd override |
| --- | --- | --- |
| VNet name | `vnet-<workload>-<stage>-<resource-token>` | `INFRA_VIRTUAL_NETWORK_NAME` |
| VNet address space | `10.0.0.0/16` | `INFRA_VIRTUAL_NETWORK_ADDRESS_PREFIX` |
| Web integration (`app-int-subnet`) | `10.0.2.0/24` | `INFRA_WEB_INTEGRATION_SUBNET_PREFIX` |
| Logic App integration (`logic-int-subnet`) | `10.0.3.0/24` | `INFRA_LOGIC_INTEGRATION_SUBNET_PREFIX` |
| Private endpoints (`backend-subnet`) | `10.0.1.0/24` | `INFRA_PRIVATE_ENDPOINT_SUBNET_PREFIX` |
| Foundry agents (`agent-subnet`) | `10.0.4.0/24` | `INFRA_AGENT_SUBNET_PREFIX` |

Both integration subnets are delegated to `Microsoft.Web/serverFarms`.
Both apps enable VNet application-traffic routing, and the Logic App also
enables content-share routing. These settings use the supported
`vnetRouteAllEnabled` and `vnetContentShareEnabled` properties on the pinned
App Service API; see
[App Service routing](https://learn.microsoft.com/azure/app-service/configure-vnet-integration-routing).
Routing a content share does not authenticate or mount it.
The private endpoint subnet is separate and not delegated; it hosts 12 base
private endpoints and three agent backing-resource endpoints when agents are
enabled, including one Azure Monitor endpoint connected to an Azure
Monitor Private Link Scope (AMPLS). The scope links the Log Analytics workspace
and Application Insights component and uses private-only ingestion and query
modes. Both resources also have public ingestion and query disabled. Public
application and data-service access remains disabled.

Document Intelligence (`FormRecognizer`) omits `networkAcls.bypass` because
this account kind does not support Trusted Services. Its ACL still denies by
default with no IP or virtual-network allow rules, public access stays disabled,
and clients use its private endpoint. The
[shared Bicep schema](https://learn.microsoft.com/azure/templates/microsoft.cognitiveservices/2025-06-01/accounts#networkruleset)
and [Cognitive Services AVM](https://github.com/Azure/bicep-registry-modules/tree/main/avm/res/cognitive-services/account)
expose an optional bypass property across account kinds; that is not proof of
support for every kind. The
[Document Intelligence networking guide](https://learn.microsoft.com/azure/ai-services/document-intelligence/authentication/managed-identities-secured-access)
describes a separate trusted-services exception on **Storage** for Document
Intelligence to read training data; it is not an inbound exception on the
Document Intelligence account. This ACL shape is checked locally; Azure
preflight and private connectivity still require approved validation.

Offline validation checks canonical RFC 1918 IPv4 address space, subnet
containment and non-overlap. Agent overrides must be at least `/27`; endpoint
overrides must be at least `/26`. Endpoint count is not an IP budget: Foundry,
AMPLS and Cosmos can consume multiple addresses. `/26` supplies 59 usable IPs
after Azure's five reservations; this is a conservative structural minimum,
not a measured allocation or proof of sufficient free addresses. Verify actual
NIC allocations and free capacity during approved preflight,
especially for existing subnets, multi-region Cosmos and changing AMPLS members.
`/24` defaults leave room for growth.
Overrides are validated together with any defaults left in place.

These defaults are not approved enterprise address allocations. Obtain network
owner approval and check overlap with PBMM, connected networks and other
environments before provisioning or peering. Dev and prd have distinct VNet
names but the same default address ranges; override ranges when connected.

### Private DNS modes

Set `INFRA_PRIVATE_DNS_MODE` to one of:

| Mode | Template responsibility | Resolution prerequisite |
| --- | --- | --- |
| `policy` (default) | No zones, endpoint zone groups or VNet links | Platform policy supplies records and resolution |
| `existing` | Endpoint zone groups reference supplied zone IDs and maintain records | Platform links/central DNS already let the application VNet resolve those zones |
| `create` | Deduplicated zones, endpoint zone groups and registration-disabled links to the new application VNet | Template-created VNet; custom DNS forwarding, if used, remains external |

Use `create` for a standalone demo and `existing` with platform-owned resolution
for a centrally managed deployment. `create` is rejected with an existing VNet.
`existing` never changes VNet links in supplied zones. Peering alone does not
make another VNet's zones available.

```powershell
azd env set INFRA_PRIVATE_DNS_MODE create
```

In `existing` mode, set `INFRA_EXISTING_PRIVATE_DNS_ZONE_IDS` to a JSON object
mapping **canonical zone names** to full zone resource IDs. Zone IDs can be in
another approved subscription/resource group in the same tenant. Supplying
zone-group IDs is not supported. All required zones must be supplied; invalid,
missing and mismatched entries are rejected. Synthetic single-entry example
(not a complete deployable mapping):

```json
{
  "privatelink.blob.core.windows.net": "/subscriptions/11111111-1111-4111-8111-111111111111/resourceGroups/rg-synthetic-dns/providers/Microsoft.Network/privateDnsZones/privatelink.blob.core.windows.net"
}
```

The `privateDnsConfiguration` output lists required zone names and the resolved
zone IDs. Base coverage includes App Service (site and SCM), Storage
blob/file/queue/table, SQL, Key Vault and Document Intelligence. Foundry's
single account endpoint uses cognitive-services, OpenAI and services-ai zones.
The OpenAI zone is still required even though the standalone OpenAI account
is removed. Agent Search/Cosmos add their own zones; agent Storage reuses the
blob zone. AMPLS requires all five zones documented in
[Azure Monitor Private Link](https://learn.microsoft.com/azure/azure-monitor/fundamentals/private-link-configure#review-endpoints-dns-settings),
including `privatelink.agentsvc.azure-automation.net`.

In policy mode, confirm policy coverage; remediation can finish after provisioning.
Before application release, verify endpoint approval, zone groups/records, both
site and SCM name resolution, private Azure Monitor DNS resolution, and private
service resolution from the application VNet and approved deployment/client
networks. Confirm telemetry ingestion and workspace/App Insights queries through
the private link; public monitoring access is intentionally disabled.

From the application VNet and the approved deployment/client network, verify
that each service hostname resolves through the intended private endpoint and
that its service port is reachable. Check site and SCM HTTPS (443), invoice
Blob HTTPS (443), runtime Blob/Queue/Table HTTPS (443), Key Vault and AI HTTPS
(443), and SQL connectivity when its application integration is approved.
For any future Azure Files content mount, also verify the file endpoint and
SMB (445). Do not use successful DNS resolution as evidence of authorization,
or a successful template build as evidence of private connectivity. Provisioning
does not run these live checks.

Peering, UDRs, NSGs, firewall/WAF access, central DNS forwarding/resolver
configuration and links to existing DNS zones remain separately approved platform work.
DNS records alone do not provide connectivity or resolution from the selected VNet.
This template does not establish forced firewall egress or PBMM compliance.

The VNet and three base subnet ID inputs are consumed only when all four are set;
leave them unset when creating a new VNet. Partial input is rejected. The old direct parameter
name `privateDnsZoneIds` remains rejected, and nine `INFRA_DNS_*_ZONE_ID`
variables are not consumed. Use the new canonical-name mapping for `existing`
mode instead. No operator-owned files are migrated.
For any already-provisioned environment, this is a network topology change, not
a drop-in update: obtain a reviewed migration/rollback plan and preview before
applying. Existing-network mode references only the supplied VNet and subnet IDs; it
does not adopt or manage them.

### Foundry account and project

Every new-environment deployment includes a Foundry (`AIServices`) account and
project using the [Foundry pattern AVM](https://github.com/Azure/bicep-registry-modules/tree/avm/ptn/ai-ml/ai-foundry/0.7.0/avm/ptn/ai-ml/ai-foundry),
pinned to 0.7.0. Standalone OpenAI, its extraction/reasoning deployments, grants,
endpoint and template-owned preparation settings have been removed; Document
Intelligence is preserved. The Logic App's inference settings
reference Foundry; application/workflow content is still deployed separately.

The [vendored AVM](modules/ai/vendor/ai-foundry/README.md) disables public access,
sets network ACLs to deny by default, and removes an unused bypass input.
Upstream otherwise requires
AVM-owned DNS zone groups to disable public access. The existing private endpoint
module creates one Foundry `account` endpoint in the selected private endpoint
subnet, with DNS owned according to the selected mode. The project uses the
account's private endpoint. Private agents use the separate delegated agent subnet.

| Purpose | Default | Optional azd override |
| --- | --- | --- |
| Account name | `aif-<workload>-<stage>-<resource-token>` | `INFRA_FOUNDRY_NAME` |
| Project name | `proj-<workload>-<stage>-<resource-token>` | `INFRA_FOUNDRY_PROJECT_NAME` |
| Region | `AZURE_LOCATION` | `INFRA_FOUNDRY_LOCATION` |

The account uses `INFRA_COGNITIVE_SERVICES_SKU_NAME` (default `S0`). Obtain owner
approval for SKU, cost, region availability, names and policy coverage before
provisioning. Account and project have system-assigned identities; local/key
authentication is disabled. The wrapper never creates associated resources or
explicit capability hosts; the parent wires agent services separately. The parent
template grants the workflow identity
account-scoped inference access when `assignRole=true`, as described in the
role matrix above. Other users and applications need separate approval/grants.

Outputs `foundryResourceId`, `foundryProjectResourceId`, `foundryEndpoint` and
`foundryProjectEndpoint` expose non-secret IDs/URLs for subsequent integration.
These outputs do not prove data-plane connectivity or authorize API tests.

### Private standard agents

`INFRA_ENABLE_FOUNDRY_AGENT_SERVICES` defaults to `true`. A fresh account is
created with BYO-VNet network injection, independent of DNS mode. Injection
automatically owns the account capability host; the template declares only the
project capability host using API `2025-12-01`. It creates AAD project connections
and the project identity's backing-resource roles. No agent code, agent
definition, container registry or hosted-agent container is deployed.

| Input | Default |
| --- | --- |
| `INFRA_CREATE_FOUNDRY_AGENT_SEARCH` | `true` |
| `INFRA_CREATE_FOUNDRY_AGENT_STORAGE` | `true` |
| `INFRA_CREATE_FOUNDRY_AGENT_COSMOS` | `true` |
| `INFRA_FOUNDRY_AGENT_SEARCH_SKU` | `basic` |
| `INFRA_FOUNDRY_AGENT_SEARCH_REPLICA_COUNT` / `INFRA_FOUNDRY_AGENT_SEARCH_PARTITION_COUNT` | `1` / `1` |
| `INFRA_FOUNDRY_AGENT_COSMOS_SERVERLESS` | `true` |
| `INFRA_FOUNDRY_AGENT_COSMOS_TOTAL_THROUGHPUT_LIMIT` | `5000` RU/s, used only for provisioned-throughput accounts |

Name overrides are `INFRA_FOUNDRY_AGENT_SEARCH_NAME`,
`INFRA_FOUNDRY_AGENT_STORAGE_NAME` and `INFRA_FOUNDRY_AGENT_COSMOS_NAME`.
For each service, either create it or set its creation flag to false and
supply the corresponding `INFRA_EXISTING_FOUNDRY_AGENT_<SEARCH|STORAGE|COSMOS>_RESOURCE_ID`.
Conflicting/missing selections are rejected; name overrides apply only to
created resources. Existing resources are not
redeclared or made public; the application adds approved endpoints and project
grants. Their private-access, authentication, SKU and capacity settings must
already be compatible. Disabling agents suppresses all agent-only resources,
endpoints, injection, subnet, connections and grants.

Agent Storage is separate from invoice/runtime accounts. Project grants include
Search Index Data Contributor and Search Service Contributor; Storage Blob Data
Contributor and Storage Account Contributor for capability-host provisioning;
and Cosmos DB Operator. After the project host provisions its stores, the
template grants Storage Blob Data Owner on the agent container and Cosmos
data contributor on `enterprise_memory`, covering classic and Responses runtime
containers. Every grant honors `INFRA_ASSIGN_ROLE`; false requires externally
provisioned permissions. No deployer or human roles are assigned automatically.
These services add cost even without application traffic; Search is paid,
Storage is consumption-based, and Cosmos pricing depends on the chosen mode.

Foundry and the VNet must be in the same region. A new injected account is a
prerequisite; adding injection to an existing inference-only account is not
supported. Retire old infrastructure only through a separately approved manual
procedure. Incremental deployments do not delete omitted standalone OpenAI
resources or revoke old roles. Do not change naming overrides casually.

For an existing delegated subnet, this explicit **read-only Azure check**
detects incompatible accounts, delegation/size and planned/existing account region:

```powershell
node ./infra/check-foundry-network.cjs --subscription '<approved-subscription-id>' --resource-group '<approved-resource-group>' --account-name '<planned-foundry-name>' --agent-subnet-id '<approved-subnet-id>' --location '<approved-region>'
```

It does not deploy or check DNS, free IPs, model compatibility/quota, backing
service permissions or platform egress. Those need approved preflight and private
runtime checks. Fresh template-created networks are validated structurally
offline; their live configuration must still be inspected after provisioning.
See [Foundry private-network requirements](https://learn.microsoft.com/azure/foundry/agents/how-to/virtual-networks).

`foundryAgentConfiguration` outputs the subnet, backing-resource IDs, project
principal and project capability host. Successful provisioning is not proof of
agent runtime, retrieval or inference.

### Content Understanding models and defaults

The Foundry account deploys the models used by Content Understanding:

| Purpose | Model (version) | Foundry deployment |
| --- | --- | --- |
| Default completion for prebuilt and search analyzers | `gpt-5.6-luna` (`2026-07-09`) | `cu-gpt-5-6-luna` |
| Alternate chat completion model | `gpt-6.1-sol` (`2026-09-29`) | `cu-gpt-6-1-sol` |
| Embeddings for analyzers that use them | `text-embedding-3-large` (`1`) | `cu-text-embedding-3-large` |

Model names and versions can be overridden with the matching
`INFRA_CONTENT_UNDERSTANDING_*_MODEL_NAME` and
`INFRA_CONTENT_UNDERSTANDING_*_MODEL_VERSION` azd variables. Foundry model
deployments use `GlobalStandard` with capacity `1` by default; optional
`INFRA_FOUNDRY_MODEL_DEPLOYMENT_SKU_NAME` and
`INFRA_FOUNDRY_MODEL_DEPLOYMENT_CAPACITY` overrides are available. Confirm
model availability, quota, regional behavior, SKU, and cost with the service
owner before provisioning. The deployment template does not verify live model
availability or quota.

Content Understanding resource-level defaults are a separate data-plane
configuration, disabled by default during provision. After provisioning and
reviewing the endpoint and model deployment outputs, run the helper from a
network with private Foundry endpoint access. This optional helper requires
PowerShell 7+ on all operating systems:

```powershell
pwsh -NoProfile -File ./infra/Set-ContentUnderstandingDefault.ps1 `
  -Endpoint '<approved-foundry-endpoint>'
```

By default, the helper prints the planned mappings and sends no Azure request.
Only after separate approval, run it with `-Apply` and confirm the PowerShell
operation. It uses Azure CLI Microsoft Entra authentication (no API key) and
requires the signed-in principal to have the necessary Content Understanding
data-plane defaults read/write permission. Runtime analysis uses the separate
Cognitive Services Content Understanding Reader grant, which is not permission
to configure defaults. The default mapping points
`prebuilt-analyzer-completion` and `prebuilt-analyzer-completion-mini` to
GPT-5.6-Luna, and `prebuilt-analyzer-embedding` to the embedding deployment.
GPT-6.1-Sol is registered by model name for analyzers that explicitly select
it. Pass the matching model-name overrides to the helper if you override the
Bicep model names. Deployment names are fixed in the template and helper and
must remain aligned if either is changed.

To automate this step, explicitly enable the postprovision hook:

```powershell
azd env set INFRA_CONFIGURE_CONTENT_UNDERSTANDING_DEFAULTS true
```

Provision must then run on a privately connected runner with Azure CLI,
PowerShell and defaults read/write permission. The hook uses the explicit azd
target and the latest successful matching deployment's endpoint/model outputs.
It checks private DNS, reads existing mappings, preserves unrelated entries,
patches only changed owned entries and verifies readback. Disabled means no
Azure calls. Enabled dependency, DNS, permissions or API failures fail the hook;
they do not roll back successful infrastructure provisioning or open public
access. After correcting the prerequisite, rerun the postprovision hook for the
same explicitly selected environment. Analysis smoke tests remain separately
approved operations, not part of provision.

GPT-5.6-Luna and GPT-6.1-Sol use Content Understanding API
`2026-06-01-preview`. Microsoft marks this API as public preview and not
recommended for production workloads. Its preview API call, model deployment, endpoint
connectivity, permissions, and analyzer behavior have not been verified by the
offline checks below.

## 2. Run local checks

Linux/macOS (Bash):

```bash
az bicep build --file ./infra/main.bicep --stdout > /dev/null
node --test ./infra/infrastructure.test.cjs ./infra/azd-hooks.test.cjs ./infra/content-understanding.test.cjs
azd hooks run preprovision --environment dev --no-prompt
```

Windows (PowerShell):

```powershell
az bicep build --file .\infra\main.bicep --stdout | Out-Null
node --test ./infra/infrastructure.test.cjs ./infra/azd-hooks.test.cjs ./infra/content-understanding.test.cjs
azd hooks run preprovision --environment dev --no-prompt
```

These checks do not deploy resources. The azd validation hook checks inputs;
it does not authenticate to Azure. Hook tests use temporary synthetic azd
environments to check validation success/failure and deployment/teardown
guards. They exercise POSIX hooks on Linux/macOS and Windows hooks when
PowerShell is available; unavailable platforms are reported as skipped.
Infrastructure tests compile with `--no-restore` after the initial build and
check the hosting plan, private AI account, and restricted Foundry wrapper
contracts in the generated ARM template.
Private DNS mappings target Azure Public canonical zones; sovereign-cloud
suffixes are not supported by this contract. Bicep reports URL-linter warnings
for some of these intentional zone names.
First Bicep compilation retrieves pinned
public AVM dependencies from the registry; subsequent builds can use
`az bicep build --file ./infra/main.bicep --no-restore --stdout`
with a populated cache (redirect output as shown for your shell above).
This is not a resource deployment or Azure account query.
The pinned AVM currently emits two BCP037 schema warnings in its disabled
project capability-host definition (see its vendoring notes); compilation
succeeds. These tests do not verify live resource configuration.
Live Foundry provisioning, RBAC, DNS and
private connectivity have not been verified by these checks.

## 3. Preview and review

After local checks and owner approval:

```powershell
azd auth login --tenant-id '<approved-tenant-id>'
azd provision --preview --environment dev --no-prompt
```

- Preview contacts Azure and returns a what-if; it is not an offline check.
- Review the target and proposed changes with resource, network, and DBA owners.
- Confirm resource names, cost, region, permissions, address allocations and
  the selected DNS mode and subnet/injection associations.
- Confirm required resource-provider registrations, including `Microsoft.App`,
  `Microsoft.Search` and `Microsoft.DocumentDB` for the private agent stack.
- Validate the agent subnet's supported private/CGNAT range and reserved-range
  exclusions, dedicated ownership, actual free IPs and peered-network overlap
  against [Foundry networking limitations](https://learn.microsoft.com/azure/foundry/agents/how-to/virtual-networks#limitations).
  Platform egress must permit the documented Microsoft Entra/managed-identity
  dependencies; those flows are not made Private Link-only by this template.
- Do not accept prompts to create or switch the resource group.

## 4. Provision

Only after the preview is approved:

```powershell
azd provision --environment dev --no-prompt
```

This creates or updates infrastructure and may incur costs. Do not run
concurrent deployments against the same subscription/resource group.

## Scope and follow-up

- Creates new web and Logic Apps hosting, storage, Key Vault, monitoring, SQL,
  AI services (including a Foundry account/project with Content Understanding
  model deployments) and 13 private endpoints in
  one resource group. It either creates
  an application VNet and three subnets or references an owner-managed VNet and
  its three subnets.
- Leaves central DNS associations to PBMM policy; does not create or change
  shared VNets, DNS zones/links/groups, peering, routes, NSGs or firewalls.
- Creates the workflow identity, optional grants, and supported non-secret
  runtime/service settings described above. No secrets or storage keys are
  retrieved or configured.
- Does not initialize SQL, populate secrets, configure application user
  authentication, deploy workflows/content, supply Azure Files content-mount
  credentials, or enable report/OCR. Database integration and app hosting changes
  remain separate work.
- Provisioning is not application readiness. Complete those separate approved
  release steps before using the application.
- Application content deployment and infrastructure teardown are not supported.
