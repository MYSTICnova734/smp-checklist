import { reportHandler, type Settings } from '../../server/report'

export const onRequest = ({ request, env }: { request: Request; env: Settings }) =>
  reportHandler(request, env)
