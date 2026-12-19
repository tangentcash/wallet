import fs from 'fs';

const help = {
  "validatorstate": [
    {
      "function": "submitblock",
      "declaration": "private function validatorstate::submitblock(uint16? count = 1, uint8? unrolling = 0) returns (uint256[] | block[])",
      "description": "attempt to produce a block(s) immediately"
    },
    {
      "function": "acceptnode",
      "declaration": "private function validatorstate::acceptnode(string uri_address) returns void",
      "description": "try to accept and connect to a node possibly by ip address"
    },
    {
      "function": "verify",
      "declaration": "private view function validatorstate::verify(uint64 number, uint64 count, bool? validate) const returns uint256[]",
      "description": "verify chain and possibly re-execute each block"
    },
    {
      "function": "estimatebridgefee",
      "declaration": "public view function validatorstate::estimatebridgefee(string asset, decimal amount?) const returns ({ tip: uint64, index: uint32 | null, quotes: { asset: string, fee: decimal, expiry_block_number: uint64, publisher: address }[] } | null)",
      "description": "get active withdrawal fee quotes for a blockchain asset, collected from the validator network, normalized with the median fee; when amount is set, quotes matching the amount magnitude level are preferred"
    },
    {
      "function": "restorebridges",
      "declaration": "private function validatorstate::restorebridges(uint64? number) returns uint256[]",
      "description": "rebuild superchain bridge data from past attestations"
    },
    {
      "function": "connections",
      "declaration": "private view function validatorstate::connections() const returns validator::connection[]",
      "description": "get p2p connections"
    },
    {
      "function": "getwallet",
      "declaration": "private view function validatorstate::getwallet() const returns wallet",
      "description": "get validator wallet"
    },
    {
      "function": "rejectnode",
      "declaration": "private function validatorstate::rejectnode(string uri_address) returns void",
      "description": "reject and disconnect from a node by ip address"
    },
    {
      "function": "revert",
      "declaration": "private function validatorstate::revert(uint64 number) returns { new_tip_block_number: uint64, old_tip_block_number: uint64, transaction_delta: decimal, block_delta: decimal, state_delta: decimal, is_fork: bool }",
      "description": "revert chainstate to block number and possibly send removed transactions to mempool"
    },
    {
      "function": "getblockchains",
      "declaration": "public view function validatorstate::getblockchains() const returns superchain::asset_info[]",
      "description": "get supported blockchains"
    },
    {
      "function": "status",
      "declaration": "public view function validatorstate::status() const returns validator::status",
      "description": "get validator status"
    },
    {
      "function": "getnode",
      "declaration": "private view function validatorstate::getnode(string uri_address) const returns { validator: validator, wallet: wallet, network: map }",
      "description": "get a connected node by ip address with live network state"
    }
  ],
  "mempoolstate": [
    {
      "function": "sealkeys",
      "declaration": "private function mempoolstate::sealkeys() returns void",
      "description": "wrap the database keys with a new password read from the node's stdin (peerdata and secretdata); an empty password removes it"
    },
    {
      "function": "rotatekeys",
      "declaration": "private function mempoolstate::rotatekeys() returns void",
      "description": "atomically rotate the database encryption keys (peerdata and secretdata); requires the keys unlocked in session"
    },
    {
      "function": "addnode",
      "declaration": "private function mempoolstate::addnode(string uri_address) returns void",
      "description": "add node ip address to trial addresses"
    },
    {
      "function": "rejecttransaction",
      "declaration": "private function mempoolstate::rejecttransaction(uint256 hash) returns void",
      "description": "remove mempool transaction by hash"
    },
    {
      "function": "submittransaction",
      "declaration": "public view function mempoolstate::submittransaction(string message_hex) returns uint256",
      "description": "try to accept and relay a mempool transaction from raw data and possibly validate over latest chainstate; returns the transaction hash"
    },
    {
      "function": "getmempoolpreattestations",
      "declaration": "public view function mempoolstate::getmempoolpreattestations(uint64 offset, uint64 count, string? transaction_id, string? addresses, string? memo_account) const returns superchain::uncomputed_transaction[]",
      "description": "get off-chain transactions with preattestations, optionally filtered by a single transaction id, a comma separated list of addresses and/or a single memo account"
    },
    {
      "function": "getrawmempooltransactionbyhash",
      "declaration": "public view function mempoolstate::getrawmempooltransactionbyhash(uint256 hash) const returns string",
      "description": "get raw mempool transaction by hash"
    },
    {
      "function": "simulatetransaction",
      "declaration": "public view function mempoolstate::simulatetransaction(string message_hex) const returns txn_receipt",
      "description": "simulate transaction execution with half of the block gas limit and return the execution receipt without committing"
    },
    {
      "function": "getgasprice",
      "declaration": "public view function mempoolstate::getgasprice(string asset, double? percentile = 0.5, bool? mempool_only = true) const returns { price: decimal, paid: bool }",
      "description": "get gas price from percentile of pending transactions, optionally falling back to the latest block"
    },
    {
      "function": "getmempooltransactionbyhash",
      "declaration": "public view function mempoolstate::getmempooltransactionbyhash(uint256 hash) const returns txn",
      "description": "get mempool transaction by hash"
    },
    {
      "function": "clearnode",
      "declaration": "private function mempoolstate::clearnode(string uri_address) returns void",
      "description": "remove associated node info by ip address"
    },
    {
      "function": "getmempooltransactions",
      "declaration": "public view function mempoolstate::getmempooltransactions(bool commitment, uint64 offset, uint64 count, uint8? unrolling) const returns (uint256[] | txn[])",
      "description": "get mempool transactions"
    },
    {
      "function": "getclosestnodecount",
      "declaration": "public view function mempoolstate::getclosestnodecount() const returns uint64",
      "description": "get closest node count"
    },
    {
      "function": "getclosestnode",
      "declaration": "public view function mempoolstate::getclosestnode(uint64? offset) const returns { validator: validator, wallet: wallet }",
      "description": "get closest node info"
    },
    {
      "function": "getnextaccountnonce",
      "declaration": "public view function mempoolstate::getnextaccountnonce(string owner_address) const returns uint64",
      "description": "get account nonce for next transaction by owner"
    },
    {
      "function": "getmempooltransactionsbyowner",
      "declaration": "public view function mempoolstate::getmempooltransactionsbyowner(string address, uint64 offset, uint64 count, uint8? direction = 1, uint8? unrolling) const returns (uint256[] | txn[])",
      "description": "get mempool transactions by signing address"
    },
    {
      "function": "getaddresses",
      "declaration": "public view function mempoolstate::getaddresses(uint64 offset, uint64 count, string? services = 'consensus' | 'discovery' | 'superchain' | 'rpc' | 'production' | 'participation' | 'attestation') const returns string[]",
      "description": "get best node addresses with optional comma separated list of services"
    },
    {
      "function": "simulatebridgetransaction",
      "declaration": "private function mempoolstate::simulatebridgetransaction(string asset, string bridge_hash, string to_address, decimal to_value) returns superchain::computed_transaction",
      "description": "build an off-chain broadcast (withdrawal) transaction payload using off-chain node without signing it"
    },
    {
      "function": "getassetprice",
      "declaration": "public view function mempoolstate::getassetprice(string asset_from, string asset_to, double? percentile = 0.5) const returns decimal",
      "description": "get exchange rate of asset_from priced in asset_to from percentile of pending transactions"
    }
  ],
  "chainstate": [
    {
      "function": "getwitnessaccountsbypurpose",
      "declaration": "public view function chainstate::getwitnessaccountsbypurpose(string address, string purpose = 'witness' | 'routing' | 'bridge', uint64 offset, uint64 count) const returns multiform[]",
      "description": "get witness addresses by owner address and purpose"
    },
    {
      "function": "getwitnessaccount",
      "declaration": "public view function chainstate::getwitnessaccount(string address, string asset, string wallet_address) const returns multiform",
      "description": "get witness address by owner address, asset, wallet address"
    },
    {
      "function": "getwitnessevent",
      "declaration": "public view function chainstate::getwitnessevent(uint256 transaction_hash) const returns uniform",
      "description": "get witness event by transaction hash"
    },
    {
      "function": "worldstateroot",
      "declaration": "private view function chainstate::worldstateroot(uint256? state_hash_to_prove) const returns (uint256 | merkle_proof)",
      "description": "compute the world state root hash"
    },
    {
      "function": "getbestbridgebalances",
      "declaration": "public view function chainstate::getbestbridgebalances(string asset, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get bridge balances by asset ordered by total locked value"
    },
    {
      "function": "getbridgebalances",
      "declaration": "public view function chainstate::getbridgebalances(uint256 hash, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get bridge balances by hash"
    },
    {
      "function": "getbridgebalance",
      "declaration": "public view function chainstate::getbridgebalance(string asset, uint256 hash) const returns multiform",
      "description": "get bridge balance by asset and hash"
    },
    {
      "function": "getbestbridgeinstancesbybalance",
      "declaration": "public view function chainstate::getbestbridgeinstancesbybalance(string asset, uint64 offset, uint64 count) const returns { instance: multiform?, master?: multiform, balances: multiform[], queue: multiform[] }[]",
      "description": "get bridge instances by asset ordered by total value locked, with master witness account, balances and queued withdrawals"
    },
    {
      "function": "getbridgeinstances",
      "declaration": "public view function chainstate::getbridgeinstances(string asset, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get bridge instances by asset"
    },
    {
      "function": "getbridgeaccounts",
      "declaration": "public view function chainstate::getbridgeaccounts(uint256 hash, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get bridge accounts by hash"
    },
    {
      "function": "getbridgeaccount",
      "declaration": "public view function chainstate::getbridgeaccount(string asset, string owner_address, uint256 hash) const returns multiform",
      "description": "get bridge account by asset, owner address and hash"
    },
    {
      "function": "getvalidatorattestationrewards",
      "declaration": "public view function chainstate::getvalidatorattestationrewards(string address, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get validator attestation rewards by address"
    },
    {
      "function": "getvalidatorattestationreward",
      "declaration": "public view function chainstate::getvalidatorattestationreward(string address, string asset) const returns multiform",
      "description": "get validator attestation reward by address and asset"
    },
    {
      "function": "getvalidatorattestations",
      "declaration": "public view function chainstate::getvalidatorattestations(string address, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get validator attestations by address"
    },
    {
      "function": "getvalidatorattestationwithrewards",
      "declaration": "public view function chainstate::getvalidatorattestationwithrewards(string asset, string address) const returns multiform",
      "description": "get validator attestation by asset and address with accumulated rewards"
    },
    {
      "function": "getvalidatorattestation",
      "declaration": "public view function chainstate::getvalidatorattestation(string asset, string address) const returns multiform",
      "description": "get validator attestation by address and asset"
    },
    {
      "function": "getwitnessprogram",
      "declaration": "public view function chainstate::getwitnessprogram(string hashcode) const returns uniform",
      "description": "get witness program by hashcode (512bit number)"
    },
    {
      "function": "getvalidatorparticipationrefs",
      "declaration": "public view function chainstate::getvalidatorparticipationrefs(string owner_address, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get validator participation refs by address"
    },
    {
      "function": "getvalidatorparticipationrewards",
      "declaration": "public view function chainstate::getvalidatorparticipationrewards(string address, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get validator participation rewards by address"
    },
    {
      "function": "getvalidatorparticipationreward",
      "declaration": "public view function chainstate::getvalidatorparticipationreward(string address, string asset) const returns multiform",
      "description": "get validator participation reward by address and asset"
    },
    {
      "function": "getbestvalidatorparticipation",
      "declaration": "public view function chainstate::getbestvalidatorparticipation(uint256 commitment, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get best validator participations (zero commitment = offline, non-zero commitment = online threshold)"
    },
    {
      "function": "getvalidatorparticipations",
      "declaration": "public view function chainstate::getvalidatorparticipations(string address, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get validator participations by address"
    },
    {
      "function": "getvalidatorparticipationwithrewards",
      "declaration": "public view function chainstate::getvalidatorparticipationwithrewards(string address) const returns multiform",
      "description": "get validator participation with rewards by address"
    },
    {
      "function": "getblockgaspricebyhash",
      "declaration": "public view function chainstate::getblockgaspricebyhash(uint256 hash, string asset, double? percentile = 0.5) const returns decimal",
      "description": "get gas price from percentile of block transactions by hash"
    },
    {
      "function": "getwitnessaccounttagged",
      "declaration": "public view function chainstate::getwitnessaccounttagged(string asset, string wallet_address, uint64 offset) const returns multiform",
      "description": "get witness address by asset and wallet address"
    },
    {
      "function": "getbestbridgeinstances",
      "declaration": "public view function chainstate::getbestbridgeinstances(string asset, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get bridge instances by asset ordered by rank"
    },
    {
      "function": "getvalidatorattestationswithrewards",
      "declaration": "public view function chainstate::getvalidatorattestationswithrewards(string address) const returns multiform[]",
      "description": "get validator attestations with rewards by address"
    },
    {
      "function": "getblockgaspricebynumber",
      "declaration": "public view function chainstate::getblockgaspricebynumber(uint64 number, string asset, double? percentile = 0.5) const returns decimal",
      "description": "get gas price from percentile of block transactions by number"
    },
    {
      "function": "getwitnesstransaction",
      "declaration": "public view function chainstate::getwitnesstransaction(string asset, string transaction_id) const returns uniform",
      "description": "get witness transaction by asset and transaction id"
    },
    {
      "function": "getaccountmultiform",
      "declaration": "public view function chainstate::getaccountmultiform(string address, string column, string row) const returns multiform",
      "description": "get account storage by address, column and row"
    },
    {
      "function": "getvalidatorparticipationref",
      "declaration": "public view function chainstate::getvalidatorparticipationref(string owner_address, string ref_owner_address, string ref_asset, uint256 ref_hash) const returns multiform",
      "description": "get validator participation by ref"
    },
    {
      "function": "getmultiformsbyrowfilter",
      "declaration": "public view function chainstate::getmultiformsbyrowfilter(string type, any row, string rank_condition = '>' | '>=' | '=' | '<>' | '<=' | '<', uint256 rank_value, int8 rank_order, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get multiform by type, row and rank"
    },
    {
      "function": "getblockassetpricebynumber",
      "declaration": "public view function chainstate::getblockassetpricebynumber(uint64 number, string asset_from, string asset_to, double? percentile = 0.5) const returns decimal",
      "description": "get exchange rate of asset_from priced in asset_to from percentile of block transactions by number"
    },
    {
      "function": "getaccountmultiforms",
      "declaration": "public view function chainstate::getaccountmultiforms(string address, string column, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get account storage by address and column"
    },
    {
      "function": "getuniform",
      "declaration": "public view function chainstate::getuniform(string type, any index) const returns uniform",
      "description": "get uniform by type and index"
    },
    {
      "function": "getassetholders",
      "declaration": "public view function chainstate::getassetholders(string asset, uint256 rank) const returns uint64",
      "description": "get amount of asset holders with rank (balance value) greater or equal some value"
    },
    {
      "function": "getvalidatorproduction",
      "declaration": "public view function chainstate::getvalidatorproduction(string address) const returns multiform",
      "description": "get validator production by address"
    },
    {
      "function": "getwitnessasset",
      "declaration": "public view function chainstate::getwitnessasset(string asset) const returns uniform",
      "description": "get witness asset metadata (contract address and decimals) registered on-chain by asset handle"
    },
    {
      "function": "getwitnessaccounts",
      "declaration": "public view function chainstate::getwitnessaccounts(string address, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get witness addresses by owner address"
    },
    {
      "function": "calltransaction",
      "declaration": "public view function chainstate::calltransaction(string asset, string from_address, string to_address, string function, any... args) const returns { ...txn_receipt, to: address, result: any }",
      "description": "execute a read-only (constant) call of a program function at the current state without submitting a transaction; the function return value is in result"
    },
    {
      "function": "getblockstatebyhash",
      "declaration": "public view function chainstate::getblockstatebyhash(uint256 hash, uint8? unrolling = 0) const returns (uint256[] | (uniform|multiform)[])",
      "description": "get block state by hash"
    },
    {
      "function": "getmultiformscountbyrowfilter",
      "declaration": "public view function chainstate::getmultiformscountbyrowfilter(string type, any row, string rank_condition = '>' | '>=' | '=' | '<>' | '<=' | '<', uint256 rank_value) const returns uint64",
      "description": "get multiform count by type, row and rank"
    },
    {
      "function": "getbestvalidatorproducers",
      "declaration": "public view function chainstate::getbestvalidatorproducers(uint256 commitment, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get best validator producers (zero commitment = offline, non-zero commitment = online threshold)"
    },
    {
      "function": "getblockassetpricebyhash",
      "declaration": "public view function chainstate::getblockassetpricebyhash(uint256 hash, string asset_from, string asset_to, double? percentile = 0.5) const returns decimal",
      "description": "get exchange rate of asset_from priced in asset_to from percentile of block transactions by hash"
    },
    {
      "function": "getvalidatorparticipation",
      "declaration": "public view function chainstate::getvalidatorparticipation(string address) const returns multiform",
      "description": "get validator participation by address"
    },
    {
      "function": "getmultiform",
      "declaration": "public view function chainstate::getmultiform(string type, any column, any row) const returns multiform",
      "description": "get multiform by type, column and row"
    },
    {
      "function": "getmultiformsbycolumnfilter",
      "declaration": "public view function chainstate::getmultiformsbycolumnfilter(string type, any column, string rank_condition = '>' | '>=' | '=' | '<>' | '<=' | '<', uint256 rank_value, int8 rank_order, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get multiform by type, column and rank"
    },
    {
      "function": "getmultiformsbyrow",
      "declaration": "public view function chainstate::getmultiformsbyrow(string type, any row, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get multiform by type and row"
    },
    {
      "function": "getmultiformscountbycolumn",
      "declaration": "public view function chainstate::getmultiformscountbycolumn(string type, any column) const returns uint64",
      "description": "get multiform count by type and column"
    },
    {
      "function": "getmultiformscountbycolumnfilter",
      "declaration": "public view function chainstate::getmultiformscountbycolumnfilter(string type, any column, string rank_condition = '>' | '>=' | '=' | '<>' | '<=' | '<', uint256 rank_value) const returns uint64",
      "description": "get multiform count by type, column and rank"
    },
    {
      "function": "getbestbridgeinstancesbysecurity",
      "declaration": "public view function chainstate::getbestbridgeinstancesbysecurity(string asset, uint64 offset, uint64 count) const returns { instance: multiform, master?: multiform, balances: multiform[], queue: multiform[] }[]",
      "description": "get bridge instances by asset ordered by security level, with master witness account, balances and queued withdrawals"
    },
    {
      "function": "getbridgeinstance",
      "declaration": "public view function chainstate::getbridgeinstance(string asset, uint256 hash) const returns multiform",
      "description": "get bridge instance by asset and hash"
    },
    {
      "function": "getmultiformscountbyrow",
      "declaration": "public view function chainstate::getmultiformscountbyrow(string type, any row) const returns uint64",
      "description": "get multiform count by type and row"
    },
    {
      "function": "getaccountnonce",
      "declaration": "public view function chainstate::getaccountnonce(string address) const returns uint64",
      "description": "get account nonce by address"
    },
    {
      "function": "getaccountbalances",
      "declaration": "public view function chainstate::getaccountbalances(string address, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get account balances by address"
    },
    {
      "function": "getbestvalidatorattestations",
      "declaration": "public view function chainstate::getbestvalidatorattestations(string asset, uint256 commitment, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get best validator attestations (zero commitment = offline, non-zero commitment = online threshold)"
    },
    {
      "function": "getblockstatebynumber",
      "declaration": "public view function chainstate::getblockstatebynumber(uint64 number, uint8? unrolling = 0) const returns (uint256[] | (uniform|multiform)[])",
      "description": "get block state by number"
    },
    {
      "function": "getaccountprogram",
      "declaration": "public view function chainstate::getaccountprogram(string address) const returns uniform",
      "description": "get account program hashcode by address"
    },
    {
      "function": "getaccountuniform",
      "declaration": "public view function chainstate::getaccountuniform(string address, string index) const returns uniform",
      "description": "get account storage by address and index"
    },
    {
      "function": "getaccountbalance",
      "declaration": "public view function chainstate::getaccountbalance(string address, string asset) const returns multiform",
      "description": "get account balance by address and asset"
    },
    {
      "function": "getvalidatorproductionwithrewards",
      "declaration": "public view function chainstate::getvalidatorproductionwithrewards(string address) const returns multiform",
      "description": "get validator production with rewards by address"
    },
    {
      "function": "getvalidatorproductionreward",
      "declaration": "public view function chainstate::getvalidatorproductionreward(string address, string asset) const returns multiform",
      "description": "get validator production reward by address and asset"
    },
    {
      "function": "getmultiformsbycolumn",
      "declaration": "public view function chainstate::getmultiformsbycolumn(string type, any column, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get multiform by type and column"
    },
    {
      "function": "getvalidatorproductionrewards",
      "declaration": "public view function chainstate::getvalidatorproductionrewards(string address, uint64 offset, uint64 count) const returns multiform[]",
      "description": "get validator production rewards by address"
    }
  ],
  "txnstate": [
    {
      "function": "gettransactionbyhash",
      "declaration": "public view function txnstate::gettransactionbyhash(uint256 hash, uint8? unrolling = 0) const returns (txn | block::txn)",
      "description": "get transaction by hash"
    },
    {
      "function": "getfinalizedtransactions",
      "declaration": "public view function txnstate::getfinalizedtransactions(uint64 offset, uint64 count, uint8? unrolling = 0) const returns (uint256[] | txn[] | block::txn[])",
      "description": "get latest finalized transactions"
    },
    {
      "function": "getblocktransactionsbyhash",
      "declaration": "public view function txnstate::getblocktransactionsbyhash(uint256 hash, uint8? unrolling = 0) const returns (uint256[] | txn[] | block::txn[])",
      "description": "get block transactions by hash"
    },
    {
      "function": "gettransactionsbyowner",
      "declaration": "public view function txnstate::gettransactionsbyowner(string owner_address, uint64 offset, uint64 count, uint8? direction = 1, uint8? unrolling = 0) const returns (uint256[] | txn[] | block::txn[])",
      "description": "get transactions by owner(s), owner_address is a comma-separated list"
    },
    {
      "function": "getrawtransactionbyhash",
      "declaration": "public view function txnstate::getrawtransactionbyhash(uint256 hash) const returns string",
      "description": "get raw transaction by hash"
    },
    {
      "function": "gettransactionsbyhash",
      "declaration": "public view function txnstate::gettransactionsbyhash(uint256 hash, uint8? unrolling = 0) const returns (txn[] | block::txn[])",
      "description": "get transactions by hash (replays and aliases excluded)"
    },
    {
      "function": "getblocktransactionsbynumber",
      "declaration": "public view function txnstate::getblocktransactionsbynumber(uint64 number, uint8? unrolling = 0) const returns (uint256[] | txn[] | block::txn[])",
      "description": "get block transactions by number"
    }
  ],
  "blockstate": [
    {
      "function": "getblockbynumber",
      "declaration": "public view function blockstate::getblockbynumber(uint64 number, uint8? unrolling = 0) const returns block",
      "description": "get block by number"
    },
    {
      "function": "getblockhashbynumber",
      "declaration": "public view function blockstate::getblockhashbynumber(uint64 number) const returns uint256",
      "description": "get block hash by number"
    },
    {
      "function": "getblockproofbynumber",
      "declaration": "public view function blockstate::getblockproofbynumber(uint64 number, bool? transactions, bool? receipts, bool? states) const returns block::proof",
      "description": "get block proof by number"
    },
    {
      "function": "proveworldstatehash",
      "declaration": "private view function blockstate::proveworldstatehash(uint256 state_hash) const returns { root: uint256, path_index: uint64, branch: uint256[] }",
      "description": "prove inclusion of a live state hash under the world state root; full storage scan, admin only"
    },
    {
      "function": "getrawblockbyhash",
      "declaration": "public view function blockstate::getrawblockbyhash(uint256 hash) const returns string",
      "description": "get raw (encoded) block by hash"
    },
    {
      "function": "getblockproofbyhash",
      "declaration": "public view function blockstate::getblockproofbyhash(uint256 hash, bool? transactions, bool? receipts, bool? states) const returns block::proof",
      "description": "get block proof by hash"
    },
    {
      "function": "getblockbyhash",
      "declaration": "public view function blockstate::getblockbyhash(uint256 hash, uint8? unrolling = 0) const returns block",
      "description": "get block by hash"
    },
    {
      "function": "getblockcheckpointhash",
      "declaration": "public view function blockstate::getblockcheckpointhash() const returns uint256",
      "description": "get block checkpoint hash"
    },
    {
      "function": "getrawblockbynumber",
      "declaration": "public view function blockstate::getrawblockbynumber(uint64 number) const returns string",
      "description": "get raw (encoded) block by number"
    },
    {
      "function": "getblocktipnumber",
      "declaration": "public view function blockstate::getblocktipnumber() const returns uint64",
      "description": "get block tip number"
    },
    {
      "function": "getblocknumberbyhash",
      "declaration": "public view function blockstate::getblocknumberbyhash(uint256 hash) const returns uint64",
      "description": "get block number by hash"
    },
    {
      "function": "getblocktiphash",
      "declaration": "public view function blockstate::getblocktiphash() const returns uint256",
      "description": "get block tip hash"
    },
    {
      "function": "buildworldstateroot",
      "declaration": "private view function blockstate::buildworldstateroot() const returns uint256",
      "description": "build a merkle tree over all live world state hashes and return its root; full storage scan, admin only"
    },
    {
      "function": "getblocks",
      "declaration": "public view function blockstate::getblocks(uint64 number, uint64 count) const returns uint256[]",
      "description": "get block hashes starting from block number"
    },
    {
      "function": "getblockcheckpointnumber",
      "declaration": "public view function blockstate::getblockcheckpointnumber() const returns uint64",
      "description": "get block checkpoint number"
    }
  ],
  "utility": [
    {
      "function": "decodetransaction",
      "declaration": "public function utility::decodetransaction(string message_hex) const returns { transaction: txn, signer_message: string, signer_address: string }",
      "description": "decode transaction message and convert to object, including the recoverable signer address"
    },
    {
      "function": "encodeaddress",
      "declaration": "public function utility::encodeaddress(string public_key_hash) const returns string",
      "description": "encode public key hash"
    },
    {
      "function": "decodeaddress",
      "declaration": "public function utility::decodeaddress(string address) const returns string",
      "description": "decode address"
    },
    {
      "function": "help",
      "declaration": "public function utility::help() const returns { converters: { name: string }, functions: { domain: { function: string, declaration: string, description: string }[] } }",
      "description": "get reference of all methods with their signatures, access level and descriptions"
    },
    {
      "function": "decodemessage",
      "declaration": "public function utility::decodemessage(string message) const returns any[]",
      "description": "decode a serialized message into its raw values"
    }
  ],
  "websocket": [
    {
      "function": "subscribe",
      "declaration": "public function websocket::subscribe(string addresses, bool? blocks, bool? transactions) const returns uint64",
      "description": "subscribe to streams of incoming blocks and transactions optionally include blocks and transactions relevant to comma separated address list"
    },
    {
      "function": "unsubscribe",
      "declaration": "public function websocket::unsubscribe() const returns void",
      "description": "unsubscribe from all streams"
    }
  ]
};
const mapping = {
  "validatorstate": "Validator",
  "mempoolstate": "Mempool",
  "chainstate": "Ledger",
  "txnstate": "Transaction",
  "blockstate": "Block",
  "utility": "Utility",
  "websocket": "Web Socket"
};

let result = '# RPC Reference\n\nEvery validator-RPC method, grouped by service. This reference is generated from a live node\'s `help` method — call `help` (see [Utility RPC](#utility-rpc)) on any node to get the authoritative, current list with the same signatures and descriptions shown here. See the [RPC service guide](02-rpc.md) for transport, subscriptions and the non-JSON data extensions.\n';
for (let section in help) {
  const methods = help[section];
  result += '## ' + mapping[section] + ' RPC\n';
  for (let i = 0; i < methods.length; i++) {
    const method = methods[i];
    result += '### ' + method.function + '\n' + '```c#\n' + method.declaration.replace(section + '::', '') + '\n' + '```\n*' + method.description[0].toUpperCase() + method.description.substring(1) + '*\n';
  }
  result += '\n';
}

fs.writeFileSync('./03-rpc-reference.md', result);
