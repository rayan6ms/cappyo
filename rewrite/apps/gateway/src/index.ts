import { runPendingAccountDeletionSweep } from "./deletion";
import { handleGatewayRequest, type GatewayEnv } from "./routing";

const gatewayWorker: ExportedHandler<GatewayEnv> = {
  async fetch(request, env): Promise<Response> {
    return handleGatewayRequest(request, env);
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(runPendingAccountDeletionSweep(env));
  },
};

export default gatewayWorker;
