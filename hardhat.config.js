require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

const rawPrivateKey = (process.env.PRIVATE_KEY || "").trim();
const normalizedPrivateKey = rawPrivateKey.replace(/^0x/, "");
const PRIVATE_KEY = /^[0-9a-fA-F]{64}$/.test(normalizedPrivateKey)
  ? `0x${normalizedPrivateKey}`
  : "";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    hardhat: {},
    rootstockTestnet: {
      url: process.env.ROOTSTOCK_TESTNET_RPC_URL || "https://public-node.testnet.rsk.co",
      chainId: 31,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
    },
  },
  etherscan: {
    apiKey: {
      rootstockTestnet: process.env.ROOTSTOCK_EXPLORER_API_KEY || "placeholder",
    },
    customChains: [
      {
        network: "rootstockTestnet",
        chainId: 31,
        urls: {
          apiURL: process.env.ROOTSTOCK_EXPLORER_API_URL || "https://rootstock-testnet.blockscout.com/api",
          browserURL: process.env.ROOTSTOCK_EXPLORER_BROWSER_URL || "https://rootstock-testnet.blockscout.com",
        },
      },
    ],
  },
};
