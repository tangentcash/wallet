# ABI & Addons

A program's **ABI** (application binary interface) is the contract between callers and the program: the functions it exposes, their argument types, and how those arguments are packed into calldata. **Addons** are the host functions the VM exposes to running programs.

## The ABI

Each deployed program has a discoverable ABI listing its functions and signatures. The ABI is what lets a wallet or the RPC build a correct call without knowing the program's internals.

```mermaid
flowchart LR
    A[Function declaration] --> B[ABI entry<br/>name + arg types + return]
    B --> C[Calldata encoding]
    D["call(to, function, args...)"] --> C
```

The RPC can execute an immutable (view) function of a program and return the trace: `calltransaction(asset, from, to, function, args…)`. This is how read-only program state is queried without a transaction. See [RPC reference](../../node/services/03-rpc-reference.md).

## Argument packing

Calldata is a packed byte stream of typed arguments. The VM mode of the node exposes pack/unpack helpers for building and inspecting calldata by hand:

| Command | Purpose |
|---------|---------|
| `pack` / `unpack` | Pack multiple arguments into one calldata argument, or unpack a stream |
| `pack256` / `unpack256` | Pack/unpack a decimal uint256 to/from hex |
| `pack3_256` | Pack an asset into its uint256 encoding |

These are the building blocks for calling a function with non-trivial arguments — the same encodings the JSON-RPC `$uint256` / `$asset256` extensions use on the wire. See [Wire Format](../10-wire-format.md).

## Addons (host interface)

A program cannot touch the outside world directly; it goes through the VM's **addons** — the host functions made available in the execution environment. Addons are what a program uses to read its storage, move assets, call other programs, or inspect execution context.

```mermaid
flowchart LR
    P[Program code] -->|calls| AD[Addons / host functions]
    AD --> ST[State]
    AD --> AS[Asset transfers]
    AD --> OT[Cross-program calls]
```

Because the addon surface is fixed and deterministic, a program's observable behavior is fully determined by its source plus the deterministic host — reinforcing [VM determinism](index.md#the-vm).

### Inspecting addons

In VM mode, the debugger's `info addons` lists the addons imported into the current execution, and `info function` dumps compiled bytecode by name or declaration — useful for auditing exactly what a program can do. See [Node control](../../node/03-control.md).

## Calling conventions

- **`call` vs view call** — a `call` transaction mutates state and pays gas; an immutable function invoked through `calltransaction` runs read-only and is free, used for queries.
- **Reentrancy** — cross-program calls follow the VM's non-reentrancy controls; a program cannot be re-entered mid-execution in a way that corrupts state.
- **Payable** — a function may accept an asset value with the call, which the VM debits from the caller and credits according to the program's logic.

!!! note "ABI is the trust boundary"
    A caller trusts the ABI (and, because programs are deployed as source, can verify the ABI against the published source). It does not trust the node serving the result — that is guaranteed by [state roots](../03-state/merkle-and-roots.md).

## See also

- [Programs](index.md)
- [Transaction types: call](../05-transactions/types.md)
- [Wire Format](../10-wire-format.md)
- [Node control: VM commands](../../node/03-control.md)
