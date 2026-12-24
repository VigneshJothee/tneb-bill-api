import { createHash, timingSafeEqual } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BillService } from './service.js';
import { BillError, type BillProvider } from './types.js';

const Body = z.object({
  serviceNumber: z
    .string()
    .transform((s) => s.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^\d{9,13}$/, 'must have 9 to 13 digits')),
  mobile: z
    .string()
    .transform((s) => s.replace(/[\s-]/g, '').replace(/^\+91/, ''))
    .pipe(z.string().regex(/^[6-9]\d{9}$/, 'must be a 10-digit Indian mobile number'))
    .optional(),
  billMonth: z
    .string()
    .regex(/^\d{6}$/, 'must be MMYYYY format (e.g. 122026)')
    .optional(),
  refresh: z.boolean().default(false),
}).strict();

const digest = (s: string) => createHash('sha256').update(s).digest();

export function buildServer(opts: { apiKey: string; cacheMs: number; provider: BillProvider; logger?: boolean }): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 10_000 });
  const service = new BillService(opts.provider, opts.cacheMs);
  const key = digest(opts.apiKey);

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof BillError) return reply.code(err.httpStatus).send({ error: { code: err.code, message: err.message } });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: { code: 'invalid_request', message: err.message } });
    req.log.error(err);
    return reply.code(500).send({ error: { code: 'internal_error', message: 'Something went wrong in the bill service.' } });
  });

  app.get('/health', async () => ({ ok: true, provider: opts.provider.name }));

  // POST, so that service and mobile numbers never appear in URLs or access logs.
  app.post('/v1/bills/fetch', {
    onRequest: async (req) => {
      const sent = req.headers['x-api-key'];
      if (typeof sent !== 'string' || !timingSafeEqual(digest(sent), key)) throw new BillError('unauthorized', 'Missing or wrong x-api-key header.');
    },
  }, async (req) => {
    const parsed = Body.safeParse(req.body);
    if (!parsed.success) {
      throw new BillError('invalid_request', parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
    }
    const { refresh, billMonth, ...bill } = parsed.data;
    return service.get({ ...bill, billMonth }, refresh);
  });

  return app;
}
