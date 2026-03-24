const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with account:", deployer.address);

  const Vault = await ethers.getContractFactory("ExpiringGiftVault");
  const vault = await Vault.deploy();
  await vault.waitForDeployment();

  const address = await vault.getAddress();
  console.log("ExpiringGiftVault deployed to:", address);
  console.log("Verification command:");
  console.log(`npx hardhat verify --network rootstockTestnet ${address}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
