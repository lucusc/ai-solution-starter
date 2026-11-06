# Pinned Foundry pattern AVM

Source: [Azure Verified Module ai-foundry 0.7.0](https://github.com/Azure/bicep-registry-modules/tree/avm/ptn/ai-ml/ai-foundry/0.7.0/avm/ptn/ai-ml/ai-foundry),
commit `fb03304ac5cb8c8002d56eb30e7c7b7f422ccb23`.
The upstream MIT [license](LICENSE) is retained. [upstream.json](upstream.json)
records original source hashes (LF line endings). All 13 non-test Bicep sources
are retained so the pattern's pinned transitive references remain intact.

## Local networking adaptation

Upstream enables public account access unless both a private endpoint subnet
and private DNS zone IDs are supplied, then creates DNS zone groups. This
conflicts with this repository's private-only, PBMM policy-managed DNS design.
The network adaptations in [modules/account.bicep](modules/account.bicep) are:

- `publicNetworkAccess`: always `Disabled`.
- `networkAcls.defaultAction`: `Deny`.
- The unused `networkAcls.bypass: 'AzureServices'` input is removed. The pinned
  resource AVM does not forward this field to the account, so setting it to
  `None` would not enforce an explicit bypass override. Private-only access is
  enforced by `publicNetworkAccess: 'Disabled'`, not by that unused input.
- `networkInjections` depends on the supplied agent subnet alone, not on
  AVM-owned endpoint/DNS configuration.

The vendored [entry point](main.bicep) accepts an independent nullable
`agentSubnetResourceId` and passes it to the account module. Original hashes in
`upstream.json` remain provenance, not checksums of these locally patched files.

The repository [wrapper](../../foundry.bicep) supplies neither AVM networking nor
private endpoint/DNS inputs. The parent infrastructure creates the account's
private endpoint through its existing networking module; the selected DNS mode
owns bindings. Agent injection is supplied separately.
Do not invoke the vendored entry point directly or enable its optional services
without reviewing their network and authorization effects.

The wrapper disables AVM telemetry, associated resources, capability hosts and
model deployments. The wrapper provisions only the Foundry account and project, with
system-assigned identities and local authentication disabled. It creates no
extra Key Vault, Search, Cosmos DB, Storage or service connections, and assigns
no application/user roles. The root infrastructure template creates the
Content Understanding model deployments separately after this account exists.
Document Intelligence remains separate. Standalone OpenAI is no longer in the
root deployment graph. The root adds optional, default-enabled private standard-agent connections,
project capability host, dedicated backing services and gated roles through
owned modules; it does not enable the vendor's associated-resource switch.

## Validation and upgrades

Follow the [infrastructure local checks](../../../../README.md#2-run-local-checks)
from the repository root. First compilation restores pinned public registry
dependencies. Infrastructure tests then compile with `--no-restore` and check
the wrapper's restricted configuration in the generated ARM template.
These tests do not verify vendored source hashes or live Azure configuration.

With Bicep 0.48.1, the unmodified upstream project source emits two BCP037
warnings for `capabilityHostKind` and `tags` on the **disabled** project capability
host. They are retained rather than silently patching unrelated upstream code.
Compilation succeeds; that vendor capability host stays disabled. The separately
owned project capability-host module uses only supported schema properties.

Before upgrading, review the upstream diff and compiled deployment, update the
pin and original hashes, and reapply only adaptations still required. Prefer
returning to the registry pattern module when it supports private-only access
independently of DNS zone-group ownership. No live Azure validation is implied
by vendoring or compilation.
