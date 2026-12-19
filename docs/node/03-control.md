# CLI & Sandbox

The `tangentcash` executable is both the network node and a self-contained **smart-contract sandbox** (the "virtual machine"). One binary, two modes. This page documents the command-line interface and the sandbox's command catalog.

## Command structure

```sh
tangentcash [cli?] [--key=value?]... [path?]
```

| Token | Position | Meaning |
|-------|----------|---------|
| `cli` | first argument (optional) | Enter the **virtual-machine / smart-contract sandbox** instead of running the network node. |
| `--key=value` | anywhere before the path | Override a configuration setting on top of the config file (e.g. `--storage.logging=true`, `--network=regtest`). |
| `--machine` | anywhere before the path | Sandbox **machine mode**: one compact JSON envelope per command, no color — for scripting. |
| `path` | last argument | Location of the JSON configuration file. |

**Without `cli`** the process runs the node services (consensus + discovery + RPC) until stopped. **With `cli` as the first argument** it starts the sandbox — interactively, or as a single one-shot command if command words are supplied between `cli` and the path.

## Usage examples

1. **Run the node** with a config file:
    ```sh
    tangentcash /etc/tangentcash/config.json
    ```

2. **Run the node** with a setting overridden on the command line:
    ```sh
    tangentcash --storage.logging=true ./config.json
    ```

3. **Open the sandbox** against a local regression network:
    ```sh
    tangentcash cli --network=regtest ./config.json
    ```

4. **One-shot sandbox command** — compile then call, printing machine-readable JSON:
    ```sh
    tangentcash cli --machine "compile token.as" ./config.json
    ```

The sandbox banner (`tangent virtual machine — smart-contract sandbox · type "help"`) and a `❯` prompt appear in interactive, non-machine mode.

## Sandbox command catalog

Commands are grouped into six categories. Signatures use `[x]` for optional arguments and `?` where the code generates a random value.

### Session

| Command | Description |
|---------|-------------|
| `help [command]` | Show the command catalog, or detailed usage for one command. |
| `machine [json\|human]` | Get/set output mode (`json` prints one compact JSON envelope per command). |
| `status` | Snapshot of the current session environment. |
| `reset` | Wipe session state, program binding and balances. |
| `trap [off\|err\|all\|now]` | Drop to the interpreter after plan completion (`all`) or failure (`err`); `now` drops immediately. |
| `clear` | Clear console output. |
| `exit` | Leave the interpreter. |

### Environment

These set up the synthetic call context — caller, contract, balances and the call transaction — before `call`/`debug`/`run`.

| Command | Description |
|---------|-------------|
| `from [address\|?]` | Get/set caller address (`?` generates a random one). |
| `to [address\|?]` | Get/set contract address (`?` generates a random one). |
| `block [number]` | Get/set the virtual block number (a `+`/`-` prefix is relative to the tip). |
| `pay [value] [blockchain] [token?] [contract?]` | Get/add the caller payment for the next call (a non-positive value removes it). |
| `fund [value] [blockchain] [token?] [contract?]` | Get/set the caller balance injected before the next call (a non-positive value removes it). |
| `pay_funded [value] [blockchain] [token?] [contract?]` | Combination of `fund` then `pay`. |
| `flags [withdraw\|withdraw_with_revert\|route\|pipeline\|off]` | Get/set the feature flags of the synthetic call transaction. `withdraw`/`route` stage a temporary broadcast transaction under a pinned hash after the next call. |
| `asset [blockchain] [token?] [contract?] \| off` | Get/set the synthetic call transaction asset. |

### Program

| Command | Description |
|---------|-------------|
| `compile [path]` | Compile a script and bind it to the contract address. |
| `assemble [deploy\|call\|abi\|code] [path] [args?]` | Assemble the current program to a file (`deploy`/`call` produce a transaction payload). |
| `abi` | List the callable function declarations of the bound program. |
| `predefined [path]` | Export AngelScript language-server symbols (`as.predefined`). |

### Execution

| Command | Description |
|---------|-------------|
| `call [declaration] [args?]` | Call a function of the bound program (JSON object/array arguments supported). |
| `debug [declaration] [args?]` | Call a function with the script debugger attached. |
| `run [path]` | Execute a JSON plan file; steps are token arrays or objects. |

### Inspection

| Command | Description |
|---------|-------------|
| `result` | Return value of the last call. |
| `log` | Event log of the last call. |
| `receipt` | Receipt of the last call. |
| `changelog` | State changes committed by the last call. |
| `state_check [hash] [continue?]` | Verify the state hash derived from the committed changelog. |
| `balance [address] [blockchain] [token?] [contract?]` | Query a committed account balance from the session state. |
| `state_get [index]` | Look up a committed state entry by its changelog index. |

### Codec

Argument packing helpers for building `call` payloads and reading return encodings.

| Command | Description |
|---------|-------------|
| `pack [args?]` | Pack plain arguments into one flat stream encoding. |
| `unpack [stream]` | Decode a flat stream encoding into JSON. |
| `pack256 [integer]` | Encode a decimal `uint256` as a hex string. |
| `unpack256 [hex]` | Decode a hex `uint256` into a decimal number. |
| `pack3_256 [blockchain] [token?] [contract?]` | Encode an asset id as a hex string. |

## Smart Contract Debugger

The `debug` command attaches the **AngelScript debugger** to a call. The command set below is the debugger's; `help` lists them in-session.

### Core commands

| Command | Description |
|---------|-------------|
| `h`, `help` | Show available debugger commands. |
| `r`, `require` | Load a system or external addon. |
| `f`, `finish` | Step out of the current subroutine. |
| `p`, `print` | Print the value of a variable. |
| `e`, `eval` | Evaluate a script expression. |
| `i`, `info` | Show information about a topic (see below). |

### Info subcommands

| Subcommand | Description |
|------------|-------------|
| `info b`, `info break` | Current breakpoints. |
| `info s`, `info stack <level?>` | Stack registers at the specified level. |
| `info e`, `info exception` | The current exception. |
| `info l`, `info locals` | Local variables. |
| `info m`, `info members` | Member properties. |
| `info g`, `info globals` | Global variables. |
| `info t`, `info threads` | Suspended threads. |
| `info c`, `info code` | The source code section. |
| `info a`, `info addons` | Imported addons. |
| `info f`, `info function <declaration>` | Dump compiled function bytecode by name or declaration. |
| `info gc`, `info garbage` | Garbage-collection statistics. |

### Control commands

| Command | Description |
|---------|-------------|
| `b`, `break` | Add a breakpoint. |
| `d`, `delete` | Delete a breakpoint. |
| `c`, `continue` | Continue execution. |
| `s`, `step` | Step into a subroutine. |
| `n`, `next` | Step over a subroutine. |
| `t`, `thread` | Switch to a thread by its number. |
| `a`, `abort` | Abort the current execution. |
| `bt`, `backtrace` | Show the current call stack. |

## See also

- [Programs: ABI & Addons](../blockchain/06-programs/abi-and-addons.md) — the calling convention the sandbox exercises
- [Config](02-config.md) — every `--key=value` override target
- [RPC reference](services/03-rpc-reference.md) — the same calls against a live node (`calltransaction`, `simulatetransaction`)
