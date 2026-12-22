/**
 * GET /api/colony/presets（来源：index.js routes[2]，L408-422）。
 */
import type { HostContext } from '../../types/dsh';
import { json, type RouteDef } from '../router';

export function createPresetsRoute(ctx: HostContext): RouteDef {
  return {
    kind: 'exact',
    path: '/api/colony/presets',
    async handler(_req, res) {
      try {
        const list = await ctx.agentPresets!.list();
        const presets = (list || []).map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          broken: p.broken,
        }));
        json(res, 200, { presets });
      } catch (error) {
        json(res, 500, { error: String((error && (error as Error).message) || error) });
      }
    },
  };
}
