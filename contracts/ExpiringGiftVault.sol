// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ExpiringGiftVault
/// @notice Sender locks funds for a recipient until a deadline.
/// @dev State machine per gift: CREATED -> CLAIMED or CREATED -> REFUNDED.
contract ExpiringGiftVault {
    struct Gift {
        address sender;
        address recipient;
        uint256 amount;
        uint256 expiry;
        bool claimed;
        bool refunded;
    }

    enum GiftState {
        CREATED,
        CLAIMED,
        REFUNDED
    }

    Gift[] private gifts;

    // Simple lock to protect external value transfers from reentrancy.
    uint256 private unlocked = 1;

    event GiftCreated(
        uint256 indexed giftId,
        address indexed sender,
        address indexed recipient,
        uint256 amount,
        uint256 expiry
    );
    event GiftClaimed(
        uint256 indexed giftId,
        address indexed recipient,
        uint256 amount
    );
    event GiftRefunded(
        uint256 indexed giftId,
        address indexed sender,
        uint256 amount
    );
    event GiftRecipientUpdated(
        uint256 indexed giftId,
        address indexed sender,
        address indexed oldRecipient,
        address newRecipient
    );

    modifier nonReentrant() {
        require(unlocked == 1, "Reentrancy blocked");
        unlocked = 2;
        _;
        unlocked = 1;
    }

    /// @notice Creates a new gift funded by msg.value.
    /// @param recipient Address allowed to claim before expiry.
    /// @param expiry Unix timestamp after which sender can refund.
    /// @return giftId Newly created gift id.
    function createGift(
        address recipient,
        uint256 expiry
    ) external payable returns (uint256 giftId) {
        require(msg.value > 0, "Gift amount must be greater than zero");
        require(recipient != address(0), "Recipient cannot be zero address");
        require(expiry > block.timestamp, "Expiry must be in the future");

        giftId = gifts.length;
        gifts.push(
            Gift({
                sender: msg.sender,
                recipient: recipient,
                amount: msg.value,
                expiry: expiry,
                claimed: false,
                refunded: false
            })
        );

        emit GiftCreated(giftId, msg.sender, recipient, msg.value, expiry);
    }

    /// @notice Recipient claims gift before expiry.
    /// @param giftId Id of gift to claim.
    function claimGift(uint256 giftId) external nonReentrant {
        require(giftId < gifts.length, "Gift does not exist");

        Gift storage gift = gifts[giftId];

        require(msg.sender == gift.recipient, "Only recipient can claim");
        require(!gift.claimed, "Gift already claimed");
        require(!gift.refunded, "Gift already refunded");
        require(block.timestamp < gift.expiry, "Gift expired");

        uint256 amount = gift.amount;

        // Effects before interaction (CEI)
        gift.claimed = true;
        gift.amount = 0;

        (bool success, ) = payable(gift.recipient).call{value: amount}("");
        require(success, "Transfer to recipient failed");

        emit GiftClaimed(giftId, gift.recipient, amount);
    }

    /// @notice Sender may correct recipient address before expiry while gift is still active.
    /// @param giftId Id of gift to update.
    /// @param newRecipient Replacement recipient address.
    function updateRecipient(uint256 giftId, address newRecipient) external {
        require(giftId < gifts.length, "Gift does not exist");
        require(newRecipient != address(0), "Recipient cannot be zero address");

        Gift storage gift = gifts[giftId];

        require(msg.sender == gift.sender, "Only sender can update recipient");
        require(!gift.claimed, "Gift already claimed");
        require(!gift.refunded, "Gift already refunded");
        require(block.timestamp < gift.expiry, "Cannot update after expiry");

        address oldRecipient = gift.recipient;
        gift.recipient = newRecipient;

        emit GiftRecipientUpdated(
            giftId,
            msg.sender,
            oldRecipient,
            newRecipient
        );
    }

    /// @notice Sender refunds gift at or after expiry.
    /// @param giftId Id of gift to refund.
    function refundGift(uint256 giftId) external nonReentrant {
        require(giftId < gifts.length, "Gift does not exist");

        Gift storage gift = gifts[giftId];

        require(msg.sender == gift.sender, "Only sender can refund");
        require(!gift.claimed, "Gift already claimed");
        require(!gift.refunded, "Gift already refunded");
        require(block.timestamp >= gift.expiry, "Gift not expired yet");

        uint256 amount = gift.amount;

        // Effects before interaction (CEI)
        gift.refunded = true;
        gift.amount = 0;

        (bool success, ) = payable(gift.sender).call{value: amount}("");
        require(success, "Transfer to sender failed");

        emit GiftRefunded(giftId, gift.sender, amount);
    }

    /// @notice Returns gift details and derived state.
    function getGift(
        uint256 giftId
    )
        external
        view
        returns (
            address sender,
            address recipient,
            uint256 amount,
            uint256 expiry,
            bool claimed,
            bool refunded,
            GiftState state
        )
    {
        require(giftId < gifts.length, "Gift does not exist");
        Gift storage gift = gifts[giftId];

        sender = gift.sender;
        recipient = gift.recipient;
        amount = gift.amount;
        expiry = gift.expiry;
        claimed = gift.claimed;
        refunded = gift.refunded;
        state = _stateOf(gift);
    }

    function giftCount() external view returns (uint256) {
        return gifts.length;
    }

    function getGiftState(uint256 giftId) external view returns (GiftState) {
        require(giftId < gifts.length, "Gift does not exist");
        return _stateOf(gifts[giftId]);
    }

    function _stateOf(Gift storage gift) private view returns (GiftState) {
        if (gift.claimed) {
            return GiftState.CLAIMED;
        }
        if (gift.refunded) {
            return GiftState.REFUNDED;
        }
        return GiftState.CREATED;
    }
}
