import { handleGatewayRequest, type GatewayEnv } from "./routing";

const gatewayWorker: ExportedHandler<GatewayEnv> = {
  async fetch(request, env): Promise<Response> {
    return handleGatewayRequest(request, env);
  },
};

export default gatewayWorker;
