# Programs

On Tangent, smart contracts are called **programs**: accounts that contain executable code organized into functions. This page covers what a program is and how it runs; [ABI & Addons](abi-and-addons.md) covers calling conventions.

## From ledger to state machine

The distributed-ledger analogy (Bitcoin) explains balances but not contracts. Tangent is better modeled as a **distributed state machine**: its state carries a machine state that evolves block to block by executing arbitrary machine code, under rules defined by the **virtual machine (VM)**.

## What a program is

A program is an account whose storage includes:

- **Bytecode** — the compiled, executable form.
- **Functions** — named entry points that callers invoke with `call` transactions.
- **Program storage** — named data the program reads and writes.

Users interact by sending a **`call`** transaction naming a function and arguments; **`deploy`** creates the program and runs its initializer. See [Transaction types](../05-transactions/types.md).

## The VM

Programs run on a **modified, deterministic build of the AngelScript virtual machine**. Determinism is non-negotiable: every node must reach the identical result from identical inputs, or the [state roots](../03-state/merkle-and-roots.md) would diverge.

```mermaid
flowchart LR
    SRC[Source AngelScript] --> C[Compile<br/>deterministic]
    C --> BC[Bytecode]
    BC --> VM[VM execution]
    VM --> SC[State changes + events]
```

The VM compiles source into bytecode, and compiled modules are cached (`storage.module_cache_*`) so hot programs do not recompile on every call. See [Storage engines](../03-state/storage-engines.md).

### Determinism

The deterministic build removes or fixes anything that could vary between nodes:

- No wall-clock, random, or environment reads inside program execution.
- Fixed numeric behavior and ordering.
- Deterministic compilation — the same source always yields the same bytecode hash.

## Deployment: compressed source, not just bytecode

Programs are deployed as **compressed source code**, not opaque bytecode. Every program's original source is inspectable on-chain (compression keeps storage small), so verification is a property of the platform rather than a trust relationship:

```mermaid
flowchart LR
    A["Deploy: compressed source"] --> B[Anyone can read source]
    A --> C[Node compiles to bytecode]
    C --> D[Runs bytecode in VM]
```

!!! info "Why deploy source"
    Publishing source eliminates the "is this bytecode really what it claims?" question central to opaque-contract chains. Anyone can compile the stored source and confirm it matches the deployed program.

## Immutability and passivity

Every program is **immutable** and **passive**:

- **Immutable** — once deployed, a program's code never changes. There is no in-place upgrade path; a new version is a new program account.
- **Passive** — a program never runs on its own. It executes only when another account `call`s it. There are no scheduled or background executions.

```mermaid
sequenceDiagram
    participant U as User
    participant P as Program
    Note over P: never self-executes
    U->>P: call(f, args)
    P->>P: run f
    P-->>U: result + events
```

These two properties make a deployed program's behavior fully determined by its published source: nothing can mutate it behind your back, and it cannot act except in response to a call.

!!! warning "No upgrades"
    Immutability is a feature for trust but a constraint for maintenance. To change behavior you deploy a new program and migrate users/state to it; you cannot patch a program in place.

## See also

- [ABI & Addons](abi-and-addons.md)
- [Transactions: deploy & call](../05-transactions/types.md)
- [State model](../03-state/index.md) — program storage
- [Node control: VM mode](../../node/03-control.md) — compiling and calling locally
