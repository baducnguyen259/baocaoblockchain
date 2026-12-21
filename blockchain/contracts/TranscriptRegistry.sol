// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract TranscriptRegistry {
    struct Record {
        address issuer;
        uint64 issuedAt;
        uint64 revokedAt;
    }

    error Unauthorized();
    error InvalidValue();
    error AlreadyIssued();
    error RecordNotFound();
    error AlreadyRevoked();

    address public immutable administrator;
    bytes32 public immutable registryId;
    mapping(address => bool) public authorizedIssuers;
    mapping(bytes32 => Record) public records;
    mapping(bytes32 => bytes32) public replacements;
    mapping(address => string) public issuerNames;

    event IssuerUpdated(address indexed issuer, bool allowed);
    event TranscriptIssued(bytes32 indexed digest, address indexed issuer, bytes32 indexed studentIdHash);
    event TranscriptRevoked(bytes32 indexed digest, address indexed operator);
    event TranscriptReplaced(bytes32 indexed previousDigest, bytes32 indexed replacementDigest);
    event IssuerNameUpdated(address indexed issuer, string name);

    constructor(bytes32 instanceId) {
        if (instanceId == bytes32(0)) revert InvalidValue();
        administrator = msg.sender;
        registryId = instanceId;
        authorizedIssuers[msg.sender] = true;
        emit IssuerUpdated(msg.sender, true);
    }

    function setIssuer(address issuer, bool allowed) external {
        if (msg.sender != administrator) revert Unauthorized();
        if (issuer == address(0) || issuer == administrator) revert InvalidValue();
        authorizedIssuers[issuer] = allowed;
        emit IssuerUpdated(issuer, allowed);
    }

    bool public dualControl;
    uint256 public policyVersion;
    mapping(bytes32 => bool) public pending;
    event PolicyChanged(bool enabled);
    event Proposed(bytes32 indexed proposal, address indexed issuer);
    event Approved(bytes32 indexed proposal, address indexed approver);

    function setDualControl(bool enabled) external {
        if (msg.sender != administrator) revert Unauthorized();
        dualControl = enabled;
        policyVersion++;
        emit PolicyChanged(enabled);
    }

    function proposalKey(address issuer, bytes32[] calldata digests, bytes32[] calldata students, bytes32 previous)
        public view returns (bytes32)
    {
        return keccak256(abi.encode(policyVersion, issuer, digests, students, previous));
    }

    function propose(bytes32[] calldata digests, bytes32[] calldata students, bytes32 previous) external {
        if (!dualControl || !authorizedIssuers[msg.sender]) revert Unauthorized();
        if (digests.length == 0 || digests.length != students.length ||
            (previous != bytes32(0) && digests.length != 1)) revert InvalidValue();
        bytes32 key = proposalKey(msg.sender, digests, students, previous);
        pending[key] = true;
        emit Proposed(key, msg.sender);
    }

    function approve(address issuer, bytes32[] calldata digests, bytes32[] calldata students, bytes32 previous) external {
        bytes32 key = proposalKey(issuer, digests, students, previous);
        if (!dualControl || !pending[key] || issuer == msg.sender ||
            !authorizedIssuers[issuer] || !authorizedIssuers[msg.sender]) revert Unauthorized();
        delete pending[key];
        if (previous != bytes32(0)) {
            Record storage old = records[previous];
            if (old.issuer != issuer || old.revokedAt != 0) revert InvalidValue();
            old.revokedAt = uint64(block.timestamp);
            replacements[previous] = digests[0];
            emit TranscriptRevoked(previous, msg.sender);
            emit TranscriptReplaced(previous, digests[0]);
        }
        for (uint256 i; i < digests.length; i++) {
            _record(issuer, digests[i], students[i]);
        }
        emit Approved(key, msg.sender);
    }

    function issue(bytes32 digest) external {
        _issue(digest, bytes32(0));
    }

    function setIssuerName(address issuer, string calldata name) external {
        if (msg.sender != administrator) revert Unauthorized();
        if (!authorizedIssuers[issuer] || bytes(name).length > 240) revert InvalidValue();
        issuerNames[issuer] = name;
        emit IssuerNameUpdated(issuer, name);
    }

    function replace(bytes32 previousDigest, bytes32 replacementDigest, bytes32 studentIdHash) external {
        Record storage previous = records[previousDigest];
        if (previous.issuer == address(0)) revert RecordNotFound();
        if (msg.sender != previous.issuer || !authorizedIssuers[msg.sender]) revert Unauthorized();
        if (previous.revokedAt != 0) revert AlreadyRevoked();
        _issue(replacementDigest, studentIdHash);
        previous.revokedAt = uint64(block.timestamp);
        replacements[previousDigest] = replacementDigest;
        emit TranscriptRevoked(previousDigest, msg.sender);
        emit TranscriptReplaced(previousDigest, replacementDigest);
    }

    function issueWithStudent(bytes32 digest, bytes32 studentIdHash) external {
        _issue(digest, studentIdHash);
    }

    function issueBatch(bytes32[] calldata digests, bytes32[] calldata studentIdHashes) external {
        if (dualControl || !authorizedIssuers[msg.sender]) revert Unauthorized();
        if (digests.length == 0 || digests.length != studentIdHashes.length) revert InvalidValue();
        uint64 timestamp = uint64(block.timestamp);
        for (uint256 i = 0; i < digests.length; i++) {
            bytes32 digest = digests[i];
            if (digest == bytes32(0)) revert InvalidValue();
            if (records[digest].issuer != address(0)) revert AlreadyIssued();
            records[digest] = Record(msg.sender, timestamp, 0);
            emit TranscriptIssued(digest, msg.sender, studentIdHashes[i]);
        }
    }

    function _issue(bytes32 digest, bytes32 studentIdHash) internal {
        if (dualControl || !authorizedIssuers[msg.sender]) revert Unauthorized();
        _record(msg.sender, digest, studentIdHash);
    }

    function _record(address issuer, bytes32 digest, bytes32 studentIdHash) internal {
        if (digest == bytes32(0)) revert InvalidValue();
        if (records[digest].issuer != address(0)) revert AlreadyIssued();

        records[digest] = Record(issuer, uint64(block.timestamp), 0);
        emit TranscriptIssued(digest, issuer, studentIdHash);
    }

    function revoke(bytes32 digest) external {
        Record storage record = records[digest];
        if (record.issuer == address(0)) revert RecordNotFound();
        if (msg.sender != administrator &&
            (msg.sender != record.issuer || !authorizedIssuers[msg.sender])) {
            revert Unauthorized();
        }
        if (record.revokedAt != 0) revert AlreadyRevoked();

        record.revokedAt = uint64(block.timestamp);
        emit TranscriptRevoked(digest, msg.sender);
    }
}
