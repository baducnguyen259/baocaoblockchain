import { createHardhatRuntimeEnvironment } from "hardhat/hre";
import config from "../hardhat.config.js";

export const { network } = await createHardhatRuntimeEnvironment(config);
