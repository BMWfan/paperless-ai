import type { FastifyRequest } from 'fastify';
import { HttpProblem } from './helpers.js';

export function requireSameOrigin(req: FastifyRequest): void {
  const site = req.headers['sec-fetch-site'];
  if ((site && !['same-origin', 'none'].includes(String(site))) ||
      (req.headers.origin && req.headers.origin !== `${req.protocol}://${req.headers.host}`)) {
    throw new HttpProblem(403, 'Cross-origin calendar changes forbidden');
  }
}
