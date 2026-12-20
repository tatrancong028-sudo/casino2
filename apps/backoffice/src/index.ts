import { health } from "@casino/shared";

export const serviceName = "backoffice";

export function getHealth() {
  return health(serviceName);
}

export {
  XOC_DIA_GAME_CONFIG_DEFAULTS,
  getXocDiaGameConfig,
  resetXocDiaGameConfig,
  setXocDiaGameConfig,
  type XocDiaGameConfig
} from "./xoc-dia-config.js";
