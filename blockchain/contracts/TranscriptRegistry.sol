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

    /// Gán mã sổ và cấp quyền quản trị, phát hành cho ví triển khai hợp đồng.
    constructor(bytes32 instanceId) {
        if (instanceId == bytes32(0)) revert InvalidValue();
        administrator = msg.sender;
        registryId = instanceId;
        authorizedIssuers[msg.sender] = true;
        emit IssuerUpdated(msg.sender, true);
    }

    /// Cho phép quản trị viên cấp hoặc gỡ quyền phát hành của ví khác.
    function setIssuer(address issuer, bool allowed) external {
        if (msg.sender != administrator) revert Unauthorized();
        if (issuer == address(0) || issuer == administrator) revert InvalidValue();
        authorizedIssuers[issuer] = allowed;
        emit IssuerUpdated(issuer, allowed);
    }

    /// Phát hành một bảng điểm không kèm mã băm sinh viên.
    function issue(bytes32 digest) external {
        _issue(digest, bytes32(0));
    }

    /// Cho phép quản trị viên đặt tên hiển thị cho ví đang có quyền phát hành.
    function setIssuerName(address issuer, string calldata name) external {
        if (msg.sender != administrator) revert Unauthorized();
        if (!authorizedIssuers[issuer] || bytes(name).length > 240) revert InvalidValue();
        issuerNames[issuer] = name;
        emit IssuerNameUpdated(issuer, name);
    }

    /// Cho phép ví phát hành cấp bản thay thế và thu hồi bản gốc trong cùng giao dịch.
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

    /// Phát hành một bảng điểm và đưa mã băm sinh viên vào sự kiện phát hành.
    function issueWithStudent(bytes32 digest, bytes32 studentIdHash) external {
        _issue(digest, studentIdHash);
    }

    /// Ghi cả lô với cùng thời điểm phát hành và hủy giao dịch nếu có mã không hợp lệ hoặc trùng.
    function issueBatch(bytes32[] calldata digests, bytes32[] calldata studentIdHashes) external {
        if (!authorizedIssuers[msg.sender]) revert Unauthorized();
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

    /// Kiểm tra quyền và mã bảng điểm trước khi ghi nhận người phát hành.
    function _issue(bytes32 digest, bytes32 studentIdHash) internal {
        if (!authorizedIssuers[msg.sender]) revert Unauthorized();
        if (digest == bytes32(0)) revert InvalidValue();
        if (records[digest].issuer != address(0)) revert AlreadyIssued();

        records[digest] = Record(msg.sender, uint64(block.timestamp), 0);
        emit TranscriptIssued(digest, msg.sender, studentIdHash);
    }

    /// Cho phép quản trị viên hoặc ví phát hành còn quyền thu hồi bảng điểm một lần.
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
