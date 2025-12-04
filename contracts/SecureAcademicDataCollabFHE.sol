// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, euint64, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract SecureAcademicDataCollab is SepoliaConfig {
    // State variables
    uint256 public datasetCount;
    uint256 public analysisRequestCount;

    // Data structures
    struct EncryptedMetadata {
        uint256 id;
        euint32 encryptedSchema;    // encrypted schema identifier
        euint32 encryptedOwner;     // encrypted owner identifier
        euint64 encryptedSize;      // encrypted dataset size
        uint256 timestamp;
    }

    struct AnalysisRequest {
        uint256 id;
        uint256[] datasetIds;
        euint32 encryptedAnalysisSpec; // encrypted analysis spec (e.g. which test)
        bool completed;
        bytes clearResult; // stored after decryption callback
    }

    // Mappings
    mapping(uint256 => EncryptedMetadata) public encryptedMetadatas;
    mapping(uint256 => AnalysisRequest) public analysisRequests;

    // Auxiliary mappings
    mapping(uint256 => uint256) private fheRequestToAnalysisId;
    mapping(uint256 => bytes) private storedProofs;

    // Events
    event DatasetRegistered(uint256 indexed datasetId, uint256 timestamp);
    event AnalysisRequested(uint256 indexed requestId);
    event AnalysisResultPublished(uint256 indexed requestId);

    // Modifiers
    modifier onlyOwnerPlaceholder() {
        _;
    }

    /// @notice Register encrypted dataset metadata
    function registerEncryptedMetadata(
        euint32 encryptedSchema,
        euint32 encryptedOwner,
        euint64 encryptedSize
    ) public {
        datasetCount += 1;
        uint256 newId = datasetCount;

        encryptedMetadatas[newId] = EncryptedMetadata({
            id: newId,
            encryptedSchema: encryptedSchema,
            encryptedOwner: encryptedOwner,
            encryptedSize: encryptedSize,
            timestamp: block.timestamp
        });

        emit DatasetRegistered(newId, block.timestamp);
    }

    /// @notice Request a joint analysis over selected encrypted datasets
    function requestJointAnalysis(
        uint256[] memory datasetIds,
        euint32 encryptedAnalysisSpec
    ) public returns (uint256) {
        analysisRequestCount += 1;
        uint256 reqId = analysisRequestCount;

        analysisRequests[reqId] = AnalysisRequest({
            id: reqId,
            datasetIds: datasetIds,
            encryptedAnalysisSpec: encryptedAnalysisSpec,
            completed: false,
            clearResult: ""
        });

        // Prepare ciphertexts for FHE evaluation or remote processing
        bytes32[] memory ciphertexts = new bytes32[](datasetIds.length + 1);
        ciphertexts[0] = FHE.toBytes32(encryptedAnalysisSpec);

        for (uint i = 0; i < datasetIds.length; i++) {
            EncryptedMetadata storage md = encryptedMetadatas[datasetIds[i]];
            // pack one of the encrypted fields as representative ciphertext
            // Note: This is a placeholder for how multiple ciphertexts might be sent
            ciphertexts[i + 1] = FHE.toBytes32(md.encryptedSchema);
        }

        // Request remote FHE evaluation/decryption with callback
        uint256 fheReq = FHE.requestDecryption(ciphertexts, this._analysisResultCallback.selector);
        fheRequestToAnalysisId[fheReq] = reqId;

        emit AnalysisRequested(reqId);
        return reqId;
    }

    /// @notice Callback for analysis result decryption
    function _analysisResultCallback(
        uint256 fheRequestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 analysisId = fheRequestToAnalysisId[fheRequestId];
        require(analysisId != 0, "Invalid request");

        AnalysisRequest storage ar = analysisRequests[analysisId];
        require(!ar.completed, "Already completed");

        // Verify proof
        FHE.checkSignatures(fheRequestId, cleartexts, proof);
        storedProofs[fheRequestId] = proof;

        // Decode clear result (opaque bytes package)
        ar.clearResult = cleartexts;
        ar.completed = true;

        emit AnalysisResultPublished(analysisId);
    }

    /// @notice Retrieve clear analysis result for a request
    function getAnalysisResult(uint256 analysisId) public view returns (bytes memory result, bool completed) {
        AnalysisRequest storage ar = analysisRequests[analysisId];
        return (ar.clearResult, ar.completed);
    }

    /// @notice Helper to request decryption of a specific encrypted metadata field
    function requestMetadataFieldDecryption(uint256 datasetId, uint8 fieldIndex) public onlyOwnerPlaceholder {
        EncryptedMetadata storage md = encryptedMetadatas[datasetId];
        bytes32[] memory ciphertexts = new bytes32[](1);

        if (fieldIndex == 0) {
            ciphertexts[0] = FHE.toBytes32(md.encryptedSchema);
        } else if (fieldIndex == 1) {
            ciphertexts[0] = FHE.toBytes32(md.encryptedOwner);
        } else {
            ciphertexts[0] = FHE.toBytes32(md.encryptedSize);
        }

        uint256 fheReq = FHE.requestDecryption(ciphertexts, this._metadataDecryptionCallback.selector);
        fheRequestToAnalysisId[fheReq] = datasetId;
    }

    /// @notice Callback for metadata field decryption
    function _metadataDecryptionCallback(
        uint256 fheRequestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 datasetId = fheRequestToAnalysisId[fheRequestId];
        require(datasetId != 0, "Invalid request");

        // Verify proof
        FHE.checkSignatures(fheRequestId, cleartexts, proof);
        storedProofs[fheRequestId] = proof;

        // Decoded value is intentionally not stored permanently in this contract
    }

    /// @notice Utility: convert bytes32 to uint256
    function _bytes32ToUint(bytes32 b) internal pure returns (uint256) {
        return uint256(b);
    }

    /// @notice Utility: compute a lightweight hash for arrays
    function _hashDatasetArray(uint256[] memory arr) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(arr));
    }
}
