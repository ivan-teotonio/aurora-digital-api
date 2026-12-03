import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { Express } from 'express';
import swaggerUi from 'swagger-ui-express';
import { parse } from 'yaml';

const OPENAPI_FILE = path.resolve(process.cwd(), 'docs/openapi.yaml');

const swaggerDocument = parse(
  readFileSync(OPENAPI_FILE, 'utf8'),
) as Record<string, unknown>;

type SwaggerDocument = Parameters<typeof swaggerUi.setup>[0];

export { swaggerDocument };

export function registerSwagger(app: Express): void {
  app.get('/openapi.json', (_req, res) => {
    res.status(200).json(swaggerDocument);
  });

  app.use(
    '/docs',
    swaggerUi.serve,
    swaggerUi.setup(swaggerDocument as unknown as SwaggerDocument, {
      customSiteTitle: 'Aurora Digital API',
      swaggerOptions: {
        persistAuthorization: true,
      },
    }),
  );
}
