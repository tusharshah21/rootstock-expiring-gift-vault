const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");

describe("ExpiringGiftVault", function () {
  async function deployFixture() {
    const [sender, recipient, attacker] = await ethers.getSigners();
    const Vault = await ethers.getContractFactory("ExpiringGiftVault");
    const vault = await Vault.deploy();
    await vault.waitForDeployment();

    return { vault, sender, recipient, attacker };
  }

  async function createGift(vault, sender, recipient, value, ttlSeconds = 3600) {
    const now = await time.latest();
    const expiry = now + ttlSeconds;
    const tx = await vault.connect(sender).createGift(recipient.address, expiry, { value });
    await tx.wait();
    return { expiry };
  }

  it("creates a gift and stores expected state", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    const amount = ethers.parseEther("1");
    const now = await time.latest();
    const expiry = now + 1000;

    await expect(vault.connect(sender).createGift(recipient.address, expiry, { value: amount }))
      .to.emit(vault, "GiftCreated")
      .withArgs(0, sender.address, recipient.address, amount, expiry);

    const gift = await vault.getGift(0);
    expect(gift.sender).to.equal(sender.address);
    expect(gift.recipient).to.equal(recipient.address);
    expect(gift.amount).to.equal(amount);
    expect(gift.expiry).to.equal(expiry);
    expect(gift.claimed).to.equal(false);
    expect(gift.refunded).to.equal(false);
    expect(gift.state).to.equal(0n); // CREATED
    expect(await vault.giftCount()).to.equal(1n);
  });

  it("rejects zero value gift", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    const expiry = (await time.latest()) + 100;

    await expect(vault.connect(sender).createGift(recipient.address, expiry, { value: 0 }))
      .to.be.revertedWith("Gift amount must be greater than zero");
  });

  it("rejects non-future expiry", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    const now = await time.latest();

    await expect(vault.connect(sender).createGift(recipient.address, now, { value: 1 }))
      .to.be.revertedWith("Expiry must be in the future");
  });

  it("claims before expiry (happy path)", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    const amount = ethers.parseEther("1");
    await createGift(vault, sender, recipient, amount, 1200);

    const recipientBalBefore = await ethers.provider.getBalance(recipient.address);
    const tx = await vault.connect(recipient).claimGift(0);
    const receipt = await tx.wait();
    const gasPrice = receipt.gasPrice ?? receipt.effectiveGasPrice;
    const gasCost = receipt.gasUsed * gasPrice;
    const recipientBalAfter = await ethers.provider.getBalance(recipient.address);

    expect(recipientBalAfter - recipientBalBefore + gasCost).to.equal(amount);
    expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(0n);

    const gift = await vault.getGift(0);
    expect(gift.claimed).to.equal(true);
    expect(gift.refunded).to.equal(false);
    expect(gift.amount).to.equal(0n);
    expect(gift.state).to.equal(1n); // CLAIMED
  });

  it("refunds after expiry (happy path)", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    const amount = ethers.parseEther("1");
    const { expiry } = await createGift(vault, sender, recipient, amount, 100);

    await time.increaseTo(expiry + 1);

    const senderBalBefore = await ethers.provider.getBalance(sender.address);
    const tx = await vault.connect(sender).refundGift(0);
    const receipt = await tx.wait();
    const gasPrice = receipt.gasPrice ?? receipt.effectiveGasPrice;
    const gasCost = receipt.gasUsed * gasPrice;
    const senderBalAfter = await ethers.provider.getBalance(sender.address);

    expect(senderBalAfter - senderBalBefore + gasCost).to.equal(amount);
    expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(0n);

    const gift = await vault.getGift(0);
    expect(gift.claimed).to.equal(false);
    expect(gift.refunded).to.equal(true);
    expect(gift.amount).to.equal(0n);
    expect(gift.state).to.equal(2n); // REFUNDED
  });

  it("fails claim after expiry", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    const amount = ethers.parseEther("0.5");
    const { expiry } = await createGift(vault, sender, recipient, amount, 10);

    await time.increaseTo(expiry + 1);

    await expect(vault.connect(recipient).claimGift(0)).to.be.revertedWith("Gift expired");
  });

  it("fails refund before expiry", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    await createGift(vault, sender, recipient, 1000n, 500);

    await expect(vault.connect(sender).refundGift(0)).to.be.revertedWith("Gift not expired yet");
  });

  it("fails non-recipient claim", async function () {
    const { vault, sender, recipient, attacker } = await loadFixture(deployFixture);
    await createGift(vault, sender, recipient, 1000n, 500);

    await expect(vault.connect(attacker).claimGift(0)).to.be.revertedWith("Only recipient can claim");
  });

  it("fails non-sender refund", async function () {
    const { vault, sender, recipient, attacker } = await loadFixture(deployFixture);
    const { expiry } = await createGift(vault, sender, recipient, 1000n, 100);
    await time.increaseTo(expiry + 1);

    await expect(vault.connect(attacker).refundGift(0)).to.be.revertedWith("Only sender can refund");
  });

  it("allows sender to update recipient before expiry", async function () {
    const { vault, sender, recipient, attacker } = await loadFixture(deployFixture);
    await createGift(vault, sender, recipient, 1000n, 500);

    await expect(vault.connect(sender).updateRecipient(0, attacker.address))
      .to.emit(vault, "GiftRecipientUpdated")
      .withArgs(0, sender.address, recipient.address, attacker.address);

    const gift = await vault.getGift(0);
    expect(gift.recipient).to.equal(attacker.address);
  });

  it("blocks recipient update by non-sender or after expiry", async function () {
    const { vault, sender, recipient, attacker } = await loadFixture(deployFixture);
    const { expiry } = await createGift(vault, sender, recipient, 1000n, 100);

    await expect(vault.connect(attacker).updateRecipient(0, attacker.address)).to.be.revertedWith(
      "Only sender can update recipient"
    );

    await time.increaseTo(expiry + 1);
    await expect(vault.connect(sender).updateRecipient(0, attacker.address)).to.be.revertedWith(
      "Cannot update after expiry"
    );
  });

  it("prevents double claim and cross-path refund", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    await createGift(vault, sender, recipient, 1000n, 500);

    await vault.connect(recipient).claimGift(0);

    await expect(vault.connect(recipient).claimGift(0)).to.be.revertedWith("Gift already claimed");
    await expect(vault.connect(sender).refundGift(0)).to.be.revertedWith("Gift already claimed");
  });

  it("prevents double refund and cross-path claim", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    const { expiry } = await createGift(vault, sender, recipient, 1000n, 100);
    await time.increaseTo(expiry + 1);

    await vault.connect(sender).refundGift(0);

    await expect(vault.connect(sender).refundGift(0)).to.be.revertedWith("Gift already refunded");
    await expect(vault.connect(recipient).claimGift(0)).to.be.revertedWith("Gift already refunded");
  });

  it("enforces exact expiry boundary (claim blocked, refund allowed)", async function () {
    const { vault, sender, recipient } = await loadFixture(deployFixture);
    const { expiry } = await createGift(vault, sender, recipient, 1000n, 100);

    await time.increaseTo(expiry);

    await expect(vault.connect(recipient).claimGift.staticCall(0)).to.be.revertedWith("Gift expired");
    await expect(vault.connect(sender).refundGift(0)).to.emit(vault, "GiftRefunded");
  });

  it("supports multiple gifts with independent state", async function () {
    const { vault, sender, recipient, attacker } = await loadFixture(deployFixture);

    const now = await time.latest();
    const expiryA = now + 300;
    const expiryB = now + 600;

    await vault.connect(sender).createGift(recipient.address, expiryA, { value: 1111n });
    await vault.connect(attacker).createGift(recipient.address, expiryB, { value: 2222n });

    expect(await vault.giftCount()).to.equal(2n);

    await vault.connect(recipient).claimGift(0);

    const gift0 = await vault.getGift(0);
    const gift1 = await vault.getGift(1);

    expect(gift0.state).to.equal(1n);
    expect(gift1.state).to.equal(0n);
  });
});
